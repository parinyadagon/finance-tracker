import { afterEach, expect, it, vi } from "vitest";
import { awaitProof, proofSignal, SettlementGate } from "@/test/e2e/account-lifecycle-await";

afterEach(() => vi.useRealTimers());

it("unwinds into cleanup when a routed response signal never arrives", async () => {
  vi.useFakeTimers();
  let cleaned = false;
  let failure: unknown;
  const pending = awaitProof(new Promise<never>(() => {}), "missing routed response", 100)
    .catch((error: unknown) => { failure = error; }).finally(() => { cleaned = true; });
  await vi.advanceTimersByTimeAsync(101);
  expect(cleaned).toBe(true);
  await pending;
  expect(failure).toMatchObject({ message: "FT18B timed out waiting for missing routed response" });
});

it("returns the real resolved value and propagates route rejection to its waiter", async () => {
  const success = proofSignal<number>();
  success.resolve(201);
  await expect(awaitProof(success.promise, "committed command")).resolves.toBe(201);
  const failure = proofSignal<number>();
  const outcome = expect(awaitProof(failure.promise, "failed route")).rejects.toThrow("route broke");
  failure.reject(new Error("route broke"));
  await outcome;
});

it("withholds cleanup while a forwarded handler is unresolved even after its commit arrives", async () => {
  vi.useFakeTimers();
  const gate = new SettlementGate();
  const delivery = proofSignal<void>();
  gate.track(delivery.promise);
  const decision = gate.quiescence(100);
  await vi.advanceTimersByTimeAsync(101);
  await expect(decision).resolves.toMatchObject({ kind: "withheld" });
  delivery.resolve();
  await expect(gate.quiescence()).resolves.toMatchObject({ kind: "withheld" });
});

it.each([new Error("forwarded mutation failed"), undefined, null])("withholds cleanup after a tracked request rejects with %s", async (error) => {
  const gate = new SettlementGate();
  const operation = proofSignal<void>();
  gate.track(operation.promise);
  operation.reject(error);
  await expect(gate.quiescence()).resolves.toMatchObject({ kind: "withheld" });
});

it("permits cleanup only after every owned handler settles including work added by a handler", async () => {
  const gate = new SettlementGate();
  const first = proofSignal<void>(), second = proofSignal<void>();
  gate.track(first.promise.then(() => { gate.track(second.promise); }));
  const decision = gate.quiescence();
  first.resolve();
  let finished = false;
  void decision.then(() => { finished = true; });
  await Promise.resolve(); await Promise.resolve();
  expect(finished).toBe(false);
  second.resolve();
  await expect(decision).resolves.toEqual({ kind: "passed" });
});
