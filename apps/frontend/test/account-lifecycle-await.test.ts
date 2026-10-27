import { afterEach, expect, it, vi } from "vitest";
import { awaitProof, proofSignal } from "@/test/e2e/account-lifecycle-await";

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
