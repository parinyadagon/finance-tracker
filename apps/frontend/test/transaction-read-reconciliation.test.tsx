import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState, type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ThemeProvider } from "@/providers/theme-provider";
import { toast } from "@/components/ui/toast";
import { clearBrowserSessionState } from "@/lib/api/browser";
import { APIError } from "@/lib/api/error";
import { TransactionLifecycleProvider, useTransactionLifecycle } from "@/features/transactions/lifecycle/transaction-lifecycle-provider";
import type { TransactionSnapshot } from "@/features/transactions/lifecycle/transaction-read-state";
import { TransactionListContent } from "@/features/transactions/list/transaction-list-content";
import { listOptions, listPage } from "@/features/transactions/list/fixtures.test-support";
import { IncomeIntentProvider } from "@/features/transactions/income/income-intent-provider";
import { IncomePageContent } from "@/features/transactions/income/income-page-content";
import { ExpenseIntentProvider } from "@/features/transactions/expense/expense-intent-provider";
import { ExpensePageContent } from "@/features/transactions/expense/expense-page-content";
import { account, category, now, transaction } from "@/features/transactions/model/fixtures.test-support";
import type { TransactionPageResponse } from "@/lib/api/generated/ledger";

const { refresh } = vi.hoisted(() => ({ refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh, replace: vi.fn(), push: vi.fn() }), useSearchParams: () => new URLSearchParams(window.location.search) }));
vi.mock("@/features/transactions/api/revalidate", () => ({ invalidateTransactionViews: vi.fn() }));
const deleted = { undoToken: "A".repeat(43), undoExpiresAt: "2026-10-07T12:00:10Z", serverTime: "2026-10-07T12:00:00Z" };
const base = Date.parse(deleted.serverTime);
const initial = { query: "pageSize=1", page: { ...listPage("old row"), items: [transaction] }, options: listOptions };
const fresh: TransactionPageResponse = { ...initial.page, items: [], total: "7", page: 1, hasNextPage: true };
const options = async () => listOptions;
const views = { accounts: [account], categories: [category], recent: [transaction] };
const clock = () => new Date(now);

function deferred<Value>() {
  let resolve: (value: Value) => void = () => {};
  const promise = new Promise<Value>((yes) => { resolve = yes; });
  return { promise, resolve };
}
function Probe() {
  const lifecycle = useTransactionLifecycle();
  const [snapshot, setSnapshot] = useState<TransactionSnapshot<string>>({ kind: "initial", value: "mounted old snapshot" });
  return <>
    <output aria-label="pending deletions">{lifecycle?.deletedIDs.size}</output>
    <output aria-label="mounted snapshot">{lifecycle?.currentSnapshot(snapshot) ?? "rejected"}</output>
    <button onClick={() => lifecycle?.requestDelete(transaction)}>delete target</button>
    <button onClick={() => void lifecycle?.reconcile({ signal: new AbortController().signal, read: async () => "authoritative read", commit: setSnapshot })}>reconcile probe</button>
  </>;
}
function setup(children: ReactNode, props: Partial<Parameters<typeof TransactionLifecycleProvider>[0]> = {}) {
  const remove = vi.fn().mockResolvedValue(deleted);
  const restore = vi.fn().mockResolvedValue({ ...transaction, version: 3 });
  const invalidate = vi.fn().mockResolvedValue(undefined);
  const providers = { remove, restore, invalidate, clock: () => base, ...props };
  const wrap = (content: ReactNode) => <ThemeProvider initialTheme="light"><TransactionLifecycleProvider {...providers}><Probe />{content}</TransactionLifecycleProvider></ThemeProvider>;
  const rendered = render(wrap(children));
  return { ...rendered, ...providers, user: userEvent.setup(), update: (content: ReactNode) => rendered.rerender(wrap(content)) };
}
async function removeTarget(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole("button", { name: "delete target" }));
  await user.click(screen.getByRole("button", { name: "ยืนยันลบ" }));
}
beforeEach(() => { refresh.mockClear(); window.history.replaceState(null, "", "/transactions?pageSize=1"); });
afterEach(() => { toast.close(); vi.restoreAllMocks(); });

describe("Provider and transaction read consumers", () => {
  it("rejects same-query RSC during and after reconciliation without cancelling the pending browser read or losing its draft", async () => {
    const pending = deferred<typeof fresh>();
    const readPage = vi.fn((_query: string, _signal?: AbortSignal) => { void _query; void _signal; return pending.promise; });
    const s = setup(<TransactionListContent initial={initial} readPage={readPage} readOptions={options} />);
    await s.user.type(screen.getByLabelText("ค้นหาในหมายเหตุ"), "unsent draft");
    await removeTarget(s.user);
    expect(screen.getByLabelText("pending deletions")).toHaveTextContent("1");
    expect(screen.queryByRole("heading", { name: "ผลการค้นหา" })).toBeInTheDocument();
    expect(screen.getByText("กำลังโหลดรายการ…")).toBeVisible();
    expect(readPage).toHaveBeenCalledOnce();
    const signal = readPage.mock.calls[0][1];
    s.update(<TransactionListContent initial={{ ...initial }} readPage={readPage} readOptions={options} />);
    expect(signal?.aborted).toBe(false);
    expect(readPage).toHaveBeenCalledOnce();
    await act(async () => pending.resolve(fresh));
    await waitFor(() => expect(screen.getByLabelText("pending deletions")).toHaveTextContent("0"));
    expect(screen.getByText(/7 รายการ/)).toBeVisible();
    expect(screen.getByLabelText("mounted snapshot")).toHaveTextContent("rejected");
    s.update(<TransactionListContent initial={{ ...initial }} readPage={readPage} readOptions={options} />);
    expect(screen.queryByText(transaction.note ?? "")).not.toBeInTheDocument();
    expect(screen.getByLabelText("ค้นหาในหมายเหตุ")).toHaveValue("unsent draft");
    expect(readPage).toHaveBeenCalledOnce();
  });

  it("preserves IDs after invalidation and list failure, then retries only the fresh read and admits Undo version 3", async () => {
    const readPage = vi.fn().mockRejectedValueOnce(APIError.network()).mockRejectedValueOnce(APIError.network()).mockResolvedValueOnce(fresh).mockResolvedValueOnce({ ...initial.page, items: [{ ...transaction, version: 3 }] });
    const invalidate = vi.fn().mockRejectedValue(new Error("invalidation failed"));
    const s = setup(<TransactionListContent initial={initial} readPage={readPage} readOptions={options} />, { invalidate });
    await removeTarget(s.user);
    await screen.findByRole("button", { name: "ลองอีกครั้ง" });
    expect(screen.getByLabelText("pending deletions")).toHaveTextContent("1");
    await s.user.click(screen.getByRole("button", { name: "โหลดอีกครั้ง" }));
    expect(s.remove).toHaveBeenCalledOnce();
    await waitFor(() => expect(readPage).toHaveBeenCalledTimes(2));
    expect(screen.getByLabelText("pending deletions")).toHaveTextContent("1");
    await s.user.click(screen.getByRole("button", { name: "ลองอีกครั้ง" }));
    await waitFor(() => expect(screen.getByLabelText("pending deletions")).toHaveTextContent("0"));
    await s.user.click(screen.getByRole("button", { name: "Undo" }));
    await waitFor(() => expect(readPage).toHaveBeenCalledTimes(4));
    expect(await screen.findByRole("button", { name: /ลบรายการรายรับ/ })).toBeVisible();
    expect(s.restore).toHaveBeenCalledOnce();
    expect(s.remove).toHaveBeenCalledOnce();
  });

  it.each(["expiry", "410"])("keeps deletion evidence when Undo capability ends through %s", async (ending) => {
    let instant = base;
    const restore = vi.fn().mockRejectedValue(APIError.http(410, "UNDO_EXPIRED"));
    const s = setup(null, { clock: () => instant, restore });
    await removeTarget(s.user);
    if (ending === "410") await s.user.click(await screen.findByRole("button", { name: "Undo" }));
    else instant += 11000;
    await waitFor(() => expect(screen.queryByRole("button", { name: "Undo" })).not.toBeInTheDocument());
    expect(screen.getByLabelText("pending deletions")).toHaveTextContent("1");
    fireEvent.click(screen.getByRole("button", { name: "reconcile probe" }));
    await waitFor(() => expect(screen.getByLabelText("pending deletions")).toHaveTextContent("0"));
    expect(restore).toHaveBeenCalledTimes(ending === "410" ? 1 : 0);
  });

  it("starts a fresh browser read on spent-token 410 and converges to another client's restored representation", async () => {
    const readPage = vi.fn().mockResolvedValueOnce(fresh).mockResolvedValueOnce({ ...initial.page, items: [{ ...transaction, version: 3 }] });
    const restore = vi.fn().mockRejectedValue(APIError.http(410, "UNDO_EXPIRED"));
    const s = setup(<TransactionListContent initial={initial} readPage={readPage} readOptions={options} />, { restore });
    await removeTarget(s.user);
    await waitFor(() => expect(screen.getByLabelText("pending deletions")).toHaveTextContent("0"));
    await s.user.click(await screen.findByRole("button", { name: "Undo" }));
    expect(await screen.findByRole("button", { name: /ลบรายการรายรับ/ })).toBeVisible();
    expect(readPage).toHaveBeenCalledTimes(2);
    expect(restore).toHaveBeenCalledOnce();
    expect(s.remove).toHaveBeenCalledOnce();
  });

  it.each(["live", "expired"])("invalidates an externally restored row after Undo recovery 404 with %s capability", async (capability) => {
    let instant = base;
    const readPage = vi.fn().mockResolvedValueOnce({ ...initial.page, items: [{ ...transaction, version: 3 }] }).mockResolvedValueOnce(fresh);
    const restore = vi.fn().mockRejectedValue(APIError.network());
    const read = vi.fn().mockRejectedValue(APIError.http(404, "NOT_FOUND"));
    const s = setup(<TransactionListContent initial={initial} readPage={readPage} readOptions={options} />, { restore, read, clock: () => instant });
    await removeTarget(s.user);
    await screen.findByRole("button", { name: /ลบรายการรายรับ/ });
    await s.user.click(await screen.findByRole("button", { name: "Undo" }));
    const check = await screen.findByRole("button", { name: "ตรวจข้อมูลล่าสุด" });
    if (capability === "expired") instant += 11000;
    await s.user.click(check);
    await waitFor(() => expect(readPage).toHaveBeenCalledTimes(2));
    expect(screen.queryByRole("button", { name: /ลบรายการรายรับ/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Undo" }) !== null).toBe(capability === "live");
    expect(restore).toHaveBeenCalledOnce();
    expect(s.remove).toHaveBeenCalledOnce();
  });

  it("invalidates an admitted page after Delete recovery confirms 404 without manufacturing an Undo capability", async () => {
    const readPage = vi.fn().mockResolvedValueOnce(fresh).mockResolvedValueOnce(initial.page).mockResolvedValueOnce(fresh);
    const remove = vi.fn().mockResolvedValueOnce(deleted).mockRejectedValueOnce(APIError.http(409, "RESOURCE_CONFLICT"));
    const read = vi.fn().mockRejectedValue(APIError.http(404, "NOT_FOUND"));
    const s = setup(<TransactionListContent initial={initial} readPage={readPage} readOptions={options} />, { remove, read });
    await removeTarget(s.user);
    await waitFor(() => expect(screen.getByLabelText("pending deletions")).toHaveTextContent("0"));
    await s.user.click(await screen.findByRole("button", { name: "Undo" }));
    await screen.findByRole("button", { name: /ลบรายการรายรับ/ });
    await removeTarget(s.user);
    await s.user.click(await screen.findByRole("button", { name: "โหลดข้อมูลล่าสุด" }));
    await waitFor(() => expect(readPage).toHaveBeenCalledTimes(3));
    expect(screen.queryByRole("button", { name: /ลบรายการรายรับ/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Undo" })).not.toBeInTheDocument();
    expect(screen.getByLabelText("pending deletions")).toHaveTextContent("0");
  });

  it("rejects late list data and clears IDs after session reset", async () => {
    const pending = deferred<typeof fresh>();
    const readPage = vi.fn(() => pending.promise);
    const s = setup(<TransactionListContent initial={initial} readPage={readPage} readOptions={options} />);
    await removeTarget(s.user);
    act(() => clearBrowserSessionState());
    await act(async () => pending.resolve(initial.page));
    expect(screen.getByLabelText("pending deletions")).toHaveTextContent("0");
    expect(screen.getByLabelText("mounted snapshot")).toHaveTextContent("rejected");
    expect(screen.queryByLabelText("ค้นหาในหมายเหตุ")).not.toBeInTheDocument();
    expect(screen.queryByText(transaction.note ?? "")).not.toBeInTheDocument();
  });

  it("does not admit a delayed pre-Undo read or let it retire a later deletion of the same ID", async () => {
    const deletedRead = deferred<TransactionPageResponse>();
    const redeleteRead = deferred<TransactionPageResponse>();
    const readPage = vi.fn().mockImplementationOnce(() => deletedRead.promise)
      .mockResolvedValueOnce({ ...initial.page, items: [{ ...transaction, version: 3 }] })
      .mockImplementationOnce(() => redeleteRead.promise);
    const s = setup(<TransactionListContent initial={initial} readPage={readPage} readOptions={options} />);
    await removeTarget(s.user);
    await s.user.click(await screen.findByRole("button", { name: "Undo" }));
    await screen.findByRole("button", { name: /ลบรายการรายรับ/ });
    await s.user.click(screen.getByRole("button", { name: /ลบรายการรายรับ/ }));
    await s.user.click(screen.getByRole("button", { name: "ยืนยันลบ" }));
    await waitFor(() => expect(readPage).toHaveBeenCalledTimes(3));
    await act(async () => deletedRead.resolve(initial.page));
    expect(screen.getByLabelText("pending deletions")).toHaveTextContent("1");
    expect(screen.queryByRole("button", { name: /ลบรายการรายรับ/ })).not.toBeInTheDocument();
    await act(async () => redeleteRead.resolve(fresh));
    await waitFor(() => expect(screen.getByLabelText("pending deletions")).toHaveTextContent("0"));
    expect(vi.mocked(s.remove).mock.calls[1][1]).toBe(3);
  });

  it.each(["income", "expense"])("keeps the %s draft and hides stale recent rows and balances after another mounted consumer prunes", async (operation) => {
    const pending = deferred<typeof views>();
    const read = vi.fn(() => pending.promise);
    const form = operation === "income"
      ? <IncomeIntentProvider><IncomePageContent initialViews={views} initialNow={now} read={read} clock={clock} /></IncomeIntentProvider>
      : <ExpenseIntentProvider><ExpensePageContent initialViews={views} initialNow={now} read={read} clock={clock} /></ExpenseIntentProvider>;
    const s = setup(form);
    await s.user.type(screen.getByLabelText("จำนวนเงิน (บาท)"), "12.34");
    await s.user.type(screen.getByLabelText("หมายเหตุ (ไม่บังคับ)"), "form draft");
    expect(within(screen.getByRole("region", { name: "รายการล่าสุด" })).getByText(transaction.note ?? "")).toBeVisible();
    await removeTarget(s.user);
    expect(screen.queryByRole("region", { name: "รายการล่าสุด" })).not.toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "ยอดคงเหลือปัจจุบัน" })).not.toBeInTheDocument();
    await s.user.click(screen.getByRole("button", { name: "reconcile probe" }));
    await waitFor(() => expect(screen.getByLabelText("pending deletions")).toHaveTextContent("0"));
    expect(screen.queryByRole("region", { name: "รายการล่าสุด" })).not.toBeInTheDocument();
    await act(async () => pending.resolve({ ...views, accounts: [{ ...account, balanceMinor: "9000" }], recent: [] }));
    expect(await screen.findByRole("region", { name: "รายการล่าสุด" })).toHaveTextContent("ยังไม่มีรายการ");
    expect(screen.getByLabelText("จำนวนเงิน (บาท)")).toHaveValue("12.34");
    expect(screen.getByLabelText("หมายเหตุ (ไม่บังคับ)")).toHaveValue("form draft");
    expect(read).toHaveBeenCalledOnce();
    act(() => clearBrowserSessionState());
    expect(screen.queryByRole("region", { name: "รายการล่าสุด" })).not.toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "ยอดคงเหลือปัจจุบัน" })).not.toBeInTheDocument();
  });
});
