import { act, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import { clearBrowserSessionState } from "@/lib/api/browser";
import { APIError } from "@/lib/api/error";
import { createTransactionIntent } from "./transaction-intent";

type Payload = { amountMinor: string };
type Draft = { amount: string };
type Options = { labels: string[] };
type Snapshot = { payload: Payload; draft: Draft; options: Options };
type WrapperProps = { children: ReactNode };

const income = createTransactionIntent<Payload, Draft, Options>();
const expense = createTransactionIntent<Payload, Draft, Options>();

function snapshot(): Snapshot {
  return { payload: { amountMinor: "125075" }, draft: { amount: "1,250.75" }, options: { labels: ["บัญชีเดิม"] } };
}

function unloadPrevented() {
  const event = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
}

describe.each([["Income", income], ["Expense", expense]] as const)("%s intent controller", (_name, protocol) => {
  it("locks synchronously before render and replays one frozen snapshot", async () => {
    const { result } = renderHook(protocol.useIntent, { wrapper: protocol.Provider });
    const first = Promise.withResolvers<unknown>();
    const replay = Promise.withResolvers<unknown>();
    const create = vi.fn<(payload: Payload, key: string) => Promise<unknown>>()
      .mockReturnValueOnce(first.promise).mockReturnValueOnce(replay.promise);
    const original = snapshot();
    let started = Promise.resolve();
    act(() => {
      started = result.current.start(original, create);
      void result.current.start(snapshot(), create);
      void result.current.retry(create);
    });
    expect(create).toHaveBeenCalledOnce();
    const initial = create.mock.calls[0];
    expect(Object.isFrozen(initial[0])).toBe(true);
    original.payload.amountMinor = "999";
    original.draft.amount = "changed";
    await act(async () => { first.reject(APIError.network()); await started; });
    act(() => { void result.current.start(snapshot(), create); });
    expect(create).toHaveBeenCalledOnce();
    let retried = Promise.resolve();
    act(() => {
      retried = result.current.retry(create);
      void result.current.retry(create);
      void result.current.start(snapshot(), create);
    });
    expect(create).toHaveBeenCalledTimes(2);
    expect(create.mock.calls[1]).toEqual(initial);
    expect(create.mock.calls[1][0]).toBe(initial[0]);
    await act(async () => { replay.resolve(undefined); await retried; });
    let outcome: ReturnType<typeof result.current.takeOutcome>;
    act(() => { outcome = result.current.takeOutcome(); });
    expect(outcome).toEqual({ kind: "success", payload: { amountMinor: "125075" } });
  });

  it.each(["success", "rejected"] as const)("holds an off-page %s outcome until one synchronous consumption", async (kind) => {
    const { result } = renderHook(protocol.useIntent, { wrapper: protocol.Provider });
    const create = vi.fn<(payload: Payload, key: string) => Promise<unknown>>()
      .mockImplementationOnce(async () => {
        if (kind === "rejected") throw APIError.http(422, "VALIDATION_ERROR", { amountMinor: ["invalid"] });
      }).mockResolvedValue(undefined);
    const original = snapshot();
    await act(async () => { await result.current.start(original, create); });
    await act(async () => {
      await result.current.start(snapshot(), create);
      await result.current.retry(create);
    });
    expect(create).toHaveBeenCalledOnce();
    let first: ReturnType<typeof result.current.takeOutcome>;
    let second: typeof first;
    act(() => { first = result.current.takeOutcome(); second = result.current.takeOutcome(); });
    expect(first?.kind).toBe(kind);
    if (first?.kind === "rejected") expect(first.draft).toEqual(original.draft);
    expect(second).toBeUndefined();
    await act(async () => { await result.current.start(snapshot(), create); });
    expect(create).toHaveBeenCalledTimes(2);
    expect(create.mock.calls[1][1]).not.toBe(create.mock.calls[0][1]);
  });

  it.each([
    [false, APIError.http(422, "VALIDATION_ERROR"), true],
    [true, APIError.http(422, "VALIDATION_ERROR"), true],
    [false, APIError.http(403, "CSRF_INVALID"), true],
    [true, APIError.http(403, "CSRF_INVALID"), false],
    [false, APIError.http(409, "IDEMPOTENCY_CONFLICT"), false],
    [true, APIError.http(409, "IDEMPOTENCY_CONFLICT"), false],
    [false, APIError.protocol(201), false],
    [true, APIError.http(503, "INTERNAL_ERROR"), false],
  ])("preserves classification for replay=%s error=%s terminal=%s", async (resolving, error, terminal) => {
    const { result } = renderHook(protocol.useIntent, { wrapper: protocol.Provider });
    const create = vi.fn<(payload: Payload, key: string) => Promise<unknown>>().mockRejectedValue(error);
    if (resolving) create.mockRejectedValueOnce(APIError.network());
    const original = snapshot();
    await act(async () => { await result.current.start(original, create); });
    if (resolving) await act(async () => { await result.current.retry(create); });
    let outcome: ReturnType<typeof result.current.takeOutcome>;
    act(() => { outcome = result.current.takeOutcome(); });
    expect(Boolean(outcome)).toBe(terminal);
    expect(unloadPrevented()).toBe(!terminal);
    if (terminal) {
      expect(outcome).toMatchObject({ kind: "rejected", draft: original.draft });
    } else {
      const count = create.mock.calls.length;
      await act(async () => { await result.current.start(snapshot(), create); });
      expect(create).toHaveBeenCalledTimes(count);
      await act(async () => { await result.current.retry(create); });
      expect(create.mock.calls.at(-1)).toEqual(create.mock.calls[0]);
    }
  });

  it.each(["success", "failure"] as const)("ignores an old %s after reset even when a new generation is pending", async (completion) => {
    const { result } = renderHook(protocol.useIntent, { wrapper: protocol.Provider });
    const old = Promise.withResolvers<unknown>();
    const next = Promise.withResolvers<unknown>();
    const create = vi.fn<(payload: Payload, key: string) => Promise<unknown>>()
      .mockReturnValueOnce(old.promise).mockReturnValueOnce(next.promise);
    let previous = Promise.resolve();
    act(() => { previous = result.current.start(snapshot(), create); });
    expect(unloadPrevented()).toBe(true);
    act(() => { clearBrowserSessionState(); expect(unloadPrevented()).toBe(false); });
    let current = Promise.resolve();
    act(() => { current = result.current.start(snapshot(), create); });
    await act(async () => {
      if (completion === "success") old.resolve(undefined);
      else old.reject(APIError.http(422, "VALIDATION_ERROR"));
      await previous;
    });
    expect(unloadPrevented()).toBe(true);
    act(() => { expect(result.current.takeOutcome()).toBeUndefined(); });
    await act(async () => { next.resolve(undefined); await current; });
    expect(unloadPrevented()).toBe(false);
    act(() => { expect(result.current.takeOutcome()?.kind).toBe("success"); });
  });

  it("invalidates a provider that unmounts without cancelling the server request", async () => {
    const { result, unmount } = renderHook(protocol.useIntent, { wrapper: protocol.Provider });
    const request = Promise.withResolvers<unknown>();
    const create = vi.fn<(payload: Payload, key: string) => Promise<unknown>>().mockReturnValue(request.promise);
    let started = Promise.resolve();
    act(() => { started = result.current.start(snapshot(), create); });
    unmount();
    request.resolve(undefined);
    await started;
    expect(create).toHaveBeenCalledOnce();
    expect(unloadPrevented()).toBe(false);
  });
});

it("keeps both operation contexts independent while one intent is unresolved", async () => {
  function BothProviders({ children }: WrapperProps) {
    return <income.Provider><expense.Provider>{children}</expense.Provider></income.Provider>;
  }
  const { result } = renderHook(() => ({ income: income.useIntent(), expense: expense.useIntent() }), { wrapper: BothProviders });
  const createIncome = vi.fn<(payload: Payload, key: string) => Promise<unknown>>().mockRejectedValue(APIError.network());
  const createExpense = vi.fn<(payload: Payload, key: string) => Promise<unknown>>().mockResolvedValue(undefined);
  await act(async () => {
    await result.current.income.start(snapshot(), createIncome);
    await result.current.expense.start(snapshot(), createExpense);
  });
  expect(createIncome).toHaveBeenCalledOnce();
  expect(createExpense).toHaveBeenCalledOnce();
  expect(createIncome.mock.calls[0][1]).not.toBe(createExpense.mock.calls[0][1]);
  act(() => {
    expect(result.current.income.takeOutcome()).toBeUndefined();
    expect(result.current.expense.takeOutcome()?.kind).toBe("success");
  });
  expect(unloadPrevented()).toBe(true);
  act(() => { clearBrowserSessionState(); expect(unloadPrevented()).toBe(false); });
});
