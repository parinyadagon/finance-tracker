import { describe, expect, it, vi } from "vitest";
import { createTransactionReadState, type TransactionSnapshot } from "./transaction-read-state";

function deferred<Value>() {
  let resolve: (value: Value) => void = () => {};
  let reject: (error: Error) => void = () => {};
  const promise = new Promise<Value>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

describe("causal transaction read admission", () => {
  it("retires accumulated IDs after a fresh filtered read without reviving either initial or mounted browser data", async () => {
    const state = createTransactionReadState();
    const initial: TransactionSnapshot<string[]> = { kind: "initial", value: ["deleted"] };
    let mounted: TransactionSnapshot<string[]> = initial;
    await state.reconcile({ signal: new AbortController().signal, read: async () => ["deleted"], commit: (snapshot) => { mounted = snapshot; } });
    for (let index = 0; index < 1000; index++) state.deleted(`id-${index}`);
    expect(state.deletedIDs.size).toBe(1000);
    expect(state.current(initial)).toBeUndefined();
    expect(state.current(mounted)).toBeUndefined();
    let fresh: TransactionSnapshot<string[]> = initial;
    await state.reconcile({ signal: new AbortController().signal, read: async () => [], commit: (snapshot) => { fresh = snapshot; } });
    expect(state.deletedIDs.size).toBe(0);
    expect(state.revision).toBe(1000);
    expect(state.current(fresh)).toEqual([]);
    expect(state.current(initial)).toBeUndefined();
    expect(state.current(mounted)).toBeUndefined();
  });

  it.each(["delete", "undo", "redelete", "reset"])("rejects a read started before %s even when its reader ignores abort", async (change) => {
    const state = createTransactionReadState();
    if (change !== "delete") state.deleted("target");
    const pending = deferred<string[]>();
    const commit = vi.fn();
    const request = state.reconcile({ signal: new AbortController().signal, read: () => pending.promise, commit });
    if (change === "undo") state.restored("target");
    else if (change === "reset") state.end();
    else {
      if (change === "redelete") state.restored("target");
      state.deleted("target");
    }
    pending.resolve(["late"]);
    expect(await request).toBe("superseded");
    expect(commit).not.toHaveBeenCalled();
    expect(state.deletedIDs.has("target")).toBe(change === "delete" || change === "redelete");
  });

  it("retains IDs on failed and aborted reads and suppresses obsolete errors after reset", async () => {
    const state = createTransactionReadState();
    state.deleted("target");
    await expect(state.reconcile({ signal: new AbortController().signal, read: async () => { throw new Error("failure"); }, commit: vi.fn() })).rejects.toThrow("failure");
    expect(state.deletedIDs.has("target")).toBe(true);
    const controller = new AbortController();
    const pending = deferred<string[]>();
    const commit = vi.fn();
    const request = state.reconcile({ signal: controller.signal, read: () => pending.promise, commit });
    controller.abort(); pending.resolve([]);
    expect(await request).toBe("superseded");
    expect(state.deletedIDs.has("target")).toBe(true);
    const failure = deferred<string[]>();
    const late = state.reconcile({ signal: new AbortController().signal, read: () => failure.promise, commit });
    state.end(); failure.reject(new Error("late failure"));
    expect(await late).toBe("superseded");
    expect(commit).not.toHaveBeenCalled();
    expect(state.deletedIDs.size).toBe(0);
    expect(state.current({ kind: "initial", value: [] })).toBeUndefined();
  });

  it("accepts current server authority when another client has restored the same ID", async () => {
    const state = createTransactionReadState();
    state.deleted("target");
    let restored: TransactionSnapshot<string[]> = { kind: "initial", value: [] };
    await state.reconcile({ signal: new AbortController().signal, read: async () => ["target"], commit: (snapshot) => { restored = snapshot; } });
    expect(state.current(restored)).toEqual(["target"]);
    expect(state.deletedIDs.size).toBe(0);
  });
});
