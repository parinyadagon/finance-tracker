export type ProofSignal<Value> = ReturnType<typeof Promise.withResolvers<Value>>;

export function proofSignal<Value>(): ProofSignal<Value> {
  const signal = Promise.withResolvers<Value>();
  void signal.promise.catch(() => {});
  return signal;
}

export async function awaitProof<Value>(promise: Promise<Value>, phase: string, timeoutMs = 15_000): Promise<Value> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new Error(`FT18B timed out waiting for ${phase}`)), timeoutMs);
  });
  try { return await Promise.race([promise, deadline]); }
  finally { if (timer !== undefined) clearTimeout(timer); }
}

type CleanupPassed = { kind: "passed" };
type CleanupFailed = { kind: "failed"; reason: string };
type CleanupWithheld = { kind: "withheld"; reason: string };
type SettlementFailure = { error: unknown };
export type CleanupOutcome = CleanupPassed | CleanupFailed | CleanupWithheld;

export class SettlementGate {
  private readonly pending = new Set<Promise<unknown>>();
  private failure: SettlementFailure | undefined;

  track<Value>(operation: Promise<Value>): Promise<Value> {
    this.pending.add(operation);
    void operation.then(
      () => { this.pending.delete(operation); },
      (error: unknown) => { this.failure ??= { error }; this.pending.delete(operation); },
    );
    return operation;
  }

  async quiescence(timeoutMs = 15_000): Promise<CleanupOutcome> {
    const deadline = Date.now() + timeoutMs;
    try {
      while (this.pending.size > 0) {
        const remaining = deadline - Date.now();
        if (remaining <= 0) throw new Error("FT18B owned request settlement deadline expired");
        await awaitProof(Promise.allSettled([...this.pending]), "owned request settlement", remaining);
      }
    } catch (error) { this.failure ??= { error }; }
    if (this.failure !== undefined) return { kind: "withheld", reason: this.failure.error instanceof Error ? this.failure.error.message : "unknown owned request settlement" };
    return { kind: "passed" };
  }
}
