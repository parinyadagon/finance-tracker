type ReadStamp = { session: number; revision: number };
type InitialSnapshot<Value> = { kind: "initial"; value: Value };
type BrowserSnapshot<Value> = { kind: "browser"; stamp: ReadStamp; value: Value };
export type TransactionSnapshot<Value> = InitialSnapshot<Value> | BrowserSnapshot<Value>;
type ReconcileArgs<Value> = {
  signal: AbortSignal;
  read: () => Promise<Value>;
  commit: (snapshot: TransactionSnapshot<Value>) => void;
};

export function createTransactionReadState() {
  let session = 0;
  let revision = 0;
  let ended = false;
  let deletedIDs: ReadonlySet<string> = new Set();
  const matches = (stamp: ReadStamp) => !ended && stamp.session === session && stamp.revision === revision;
  return {
    get revision() { return revision; },
    get deletedIDs() { return deletedIDs; },
    activate() { ended = false; },
    end() { session++; ended = true; deletedIDs = new Set(); },
    deleted(id: string) { deletedIDs = new Set([...deletedIDs, id]); revision++; },
    restored(id: string) { deletedIDs = new Set([...deletedIDs].filter((value) => value !== id)); revision++; },
    invalidated() { revision++; },
    current<Value>(snapshot: TransactionSnapshot<Value>): Value | undefined {
      if (ended) return;
      if (snapshot.kind === "initial") return revision === 0 ? snapshot.value : undefined;
      return matches(snapshot.stamp) ? snapshot.value : undefined;
    },
    async reconcile<Value>({ signal, read, commit }: ReconcileArgs<Value>): Promise<"accepted" | "superseded"> {
      const stamp = { session, revision };
      if (signal.aborted || ended) return "superseded";
      let value: Value;
      try { value = await read(); }
      catch (error) {
        if (signal.aborted || !matches(stamp)) return "superseded";
        throw error;
      }
      if (signal.aborted || !matches(stamp)) return "superseded";
      commit({ kind: "browser", stamp, value });
      if (matches(stamp)) deletedIDs = new Set();
      return "accepted";
    },
  };
}
