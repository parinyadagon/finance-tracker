import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { APIError } from "@/lib/api/error";
import { clearBrowserSessionState } from "@/lib/api/browser";
import { TransactionLifecycleProvider } from "@/features/transactions/lifecycle/transaction-lifecycle-provider";
import { account, transaction } from "@/features/transactions/model/fixtures.test-support";
import { ReconciliationProvider, useReconciliation } from "./operation";
import type { ReconciliationResult } from "./api";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("@/features/transactions/api/revalidate", () => ({ invalidateTransactionViews: vi.fn() }));
const submission = { accountId: account.id, command: { actualBalanceMinor: "100", occurredAt: "2026-10-24T10:00:00Z", reason: "ตรวจนับ" }, rawDraft: { accountId: account.id, actualBalance: "1.00", occurredAt: "2026-10-24T17:00:00", reason: " ตรวจนับ " }, options: [{ id: account.id, name: account.name }] };
const receipt: ReconciliationResult = { status: "created", accountId: account.id, actualBalanceMinor: "100", calculatedBalanceMinor: "0", differenceMinor: "100", occurredAt: submission.command.occurredAt, adjustment: { id: transaction.id, version: 1 } };
function deferred<Value>() { let resolve!: (value: Value) => void; const promise = new Promise<Value>((yes) => { resolve = yes; }); return { promise, resolve }; }
function Probe() {
  const operation = useReconciliation(), { state } = operation;
  return <><output>{state.kind}{state.kind === "saved" ? ` ${state.reads.kind} ${state.result.status}` : ""}</output>
    <button onClick={() => { void operation.submit(submission); }}>submit</button><button onClick={() => { void operation.retry(); }}>retry</button>
    <button onClick={() => { void operation.retryReads(); }}>reads</button><button onClick={operation.startNew}>new</button></>;
}
describe("retained reconciliation operation", () => {
  it.each([{ name: "idempotency conflict", failure: APIError.http(409, "IDEMPOTENCY_CONFLICT", {}, "safe-conflict") }, { name: "request timeout", failure: APIError.http(408, "REQUEST_TIMEOUT") }])("retains unresolved key/body after $name and permits only explicit same-intent retry", async ({ failure }) => {
    const create = vi.fn().mockRejectedValueOnce(failure).mockResolvedValueOnce(receipt);
    render(<ReconciliationProvider create={create} read={async () => [account]}><Probe /></ReconciliationProvider>);
    fireEvent.click(screen.getByText("submit")); await screen.findByText("unresolved");
    fireEvent.click(screen.getByText("new")); fireEvent.click(screen.getByText("submit")); expect(create).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByText("retry")); await screen.findByText("saved ready created");
    expect(create.mock.calls[1]).toEqual(create.mock.calls[0]);
  });
  it("freezes one intent synchronously and retains original key/body across unknown, navigation and explicit retry", async () => {
    const create = vi.fn().mockRejectedValueOnce(APIError.network()).mockResolvedValueOnce(receipt);
    const read = vi.fn().mockResolvedValue([account]);
    const wrap = (show: boolean) => <TransactionLifecycleProvider invalidate={async () => {}}><ReconciliationProvider create={create} read={read}>{show && <Probe />}</ReconciliationProvider></TransactionLifecycleProvider>;
    const result = render(wrap(true));
    fireEvent.click(screen.getByText("submit")); fireEvent.click(screen.getByText("submit"));
    await screen.findByText("unresolved"); expect(create).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByText("new")); expect(screen.getByRole("status")).toHaveTextContent("unresolved");
    result.rerender(wrap(false)); result.rerender(wrap(true));
    fireEvent.click(screen.getByText("retry"));
    await screen.findByText("saved ready created"); expect(create).toHaveBeenCalledTimes(2);
    expect(create.mock.calls[0]).toEqual(create.mock.calls[1]);
    result.rerender(wrap(false)); result.rerender(wrap(true));
    expect(screen.getByRole("status")).toHaveTextContent("saved ready created");
  });
  it("keeps immutable no-op receipt and retries only reads after invalidation failure", async () => {
    const noop: ReconciliationResult = { ...receipt, status: "no-op", adjustment: null, calculatedBalanceMinor: "100", differenceMinor: "0" };
    const create = vi.fn().mockResolvedValue(noop), invalidate = vi.fn().mockRejectedValueOnce(new Error("refresh")).mockResolvedValue(undefined), read = vi.fn().mockResolvedValue([{ ...account, balanceMinor: "999" }]);
    render(<TransactionLifecycleProvider invalidate={invalidate}><ReconciliationProvider create={create} read={read}><Probe /></ReconciliationProvider></TransactionLifecycleProvider>);
    fireEvent.click(screen.getByText("submit")); await screen.findByText("saved failed no-op");
    fireEvent.click(screen.getByText("reads")); await screen.findByText("saved ready no-op");
    expect(create).toHaveBeenCalledOnce(); expect(read).toHaveBeenCalledOnce();
  });
  it("confirms off-page, rejects late read repair after startNew and clears late mutation on reset", async () => {
    const createResult = deferred<ReconciliationResult>(), readResult = deferred<typeof account[]>();
    const create = vi.fn(() => createResult.promise), invalidate = vi.fn().mockResolvedValue(undefined);
    const wrap = (show: boolean) => <TransactionLifecycleProvider invalidate={invalidate}><ReconciliationProvider create={create} read={() => readResult.promise}>{show && <Probe />}</ReconciliationProvider></TransactionLifecycleProvider>;
    const result = render(wrap(true)); fireEvent.click(screen.getByText("submit")); result.rerender(wrap(false));
    await act(async () => createResult.resolve(receipt));
    expect(invalidate).toHaveBeenCalledOnce(); result.rerender(wrap(true));
    fireEvent.click(screen.getByText("new")); await act(async () => readResult.resolve([account]));
    expect(screen.getByRole("status")).toHaveTextContent("idle");
    fireEvent.click(screen.getByText("submit")); act(() => clearBrowserSessionState());
    await act(async () => {}); expect(screen.getByRole("status")).toHaveTextContent("idle");
  });
  it("does not label an in-flight admitted browser read ready just because invalidation completed", async () => {
    const pending = deferred<typeof account[]>();
    render(<TransactionLifecycleProvider invalidate={async () => {}}><ReconciliationProvider create={async () => receipt} read={() => pending.promise}><Probe /></ReconciliationProvider></TransactionLifecycleProvider>);
    fireEvent.click(screen.getByText("submit")); await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("saved loading created"));
    await act(async () => pending.resolve([account])); await screen.findByText("saved ready created");
  });
});
