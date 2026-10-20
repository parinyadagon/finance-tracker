import { act, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import { APIError } from "@/lib/api/error";
import { selectValue } from "@/test/controls";
import { account, category, now, transaction } from "@/features/transactions/model/fixtures.test-support";
import { IncomeIntentProvider, useIncomeIntent } from "@/features/transactions/income/income-intent-provider";
import { ExpenseIntentProvider, useExpenseIntent } from "@/features/transactions/expense/expense-intent-provider";
import type { TransferViews } from "@/features/transactions/api/browser";
import { TransferIntentProvider, useTransferIntent } from "./transfer-intent-provider";
import { TransferPageContent } from "./transfer-page-content";
import { ThemeProvider } from "@/providers/theme-provider";
import { TransactionLifecycleProvider, useTransactionLifecycle } from "@/features/transactions/lifecycle/transaction-lifecycle-provider";
import { toast } from "@/components/ui/toast";

const { push } = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), push }) }));
const destination = { ...account, id: "55555555-5555-4555-8555-555555555555", name: "ธนาคาร", balanceMinor: "20000" };
const views: TransferViews = { accounts: [account, destination], categories: [], recent: [], preferences: { lastAccountId: account.id, categoryIds: [] } };

it("shows only a source hint, explicit destination and a nonblocking negative warning", async () => {
  const create = vi.fn().mockResolvedValue({ id: transaction.id, version: 1 });
  const read = vi.fn().mockResolvedValue({ ...views, accounts: [{ ...account, balanceMinor: "-20025" }, { ...destination, balanceMinor: "30025" }] });
  render(<TransferIntentProvider><TransferPageContent initialViews={views} initialNow={now} clock={() => new Date(now)} create={create} read={read} /></TransferIntentProvider>);
  expect(screen.getByLabelText("บัญชีต้นทาง")).toHaveTextContent(account.name);
  expect(screen.getByLabelText("บัญชีปลายทาง")).toHaveTextContent("เลือกบัญชีปลายทาง");
  expect(screen.queryByLabelText(/หมวด/)).not.toBeInTheDocument();
  expect(screen.getByText("คำเตือน: ยอดติดลบ ยังสามารถบันทึกรายการได้")).toBeVisible();
  const user = userEvent.setup();
  await selectValue(user, screen.getByLabelText("บัญชีปลายทาง"), destination.id);
  await user.type(screen.getByLabelText("จำนวนเงิน (บาท)"), "100.25");
  fireEvent.submit(screen.getByRole("button", { name: "บันทึกการโอนเงิน" }).closest("form")!);
  fireEvent.submit(screen.getByRole("button", { name: "บันทึกการโอนเงิน" }).closest("form")!);
  await screen.findByText("บันทึกการโอนเงินแล้ว");
  expect(create).toHaveBeenCalledOnce();
  expect(create.mock.calls[0][0]).toEqual({ sourceAccountId: account.id, destinationAccountId: destination.id, amountMinor: "10025", occurredAt: now });
  await screen.findByText("฿300.25");
});

it("offers account management when fewer than two active accounts are available", () => {
  render(<TransferIntentProvider><TransferPageContent initialViews={{ ...views, accounts: [account] }} initialNow={now} /></TransferIntentProvider>);
  expect(screen.getByRole("link", { name: "จัดการบัญชี" })).toHaveAttribute("href", "/settings/accounts");
  expect(screen.getByRole("button", { name: "บันทึกการโอนเงิน" })).toBeDisabled();
});

it.each(["sourceAccountId", "destinationAccountId"] as const)("maps safe server %s errors onto the actual role and retains the draft", async (field) => {
  const create = vi.fn().mockRejectedValue(APIError.http(422, "VALIDATION_ERROR", { [field]: ["private server detail"] }));
  const user = userEvent.setup();
  render(<TransferIntentProvider><TransferPageContent initialViews={views} initialNow={now} clock={() => new Date(now)} create={create} /></TransferIntentProvider>);
  await selectValue(user, screen.getByLabelText("บัญชีปลายทาง"), destination.id);
  await user.type(screen.getByLabelText("จำนวนเงิน (บาท)"), "100.25");
  await user.click(screen.getByRole("button", { name: "บันทึกการโอนเงิน" }));
  await waitFor(() => expect(screen.getByLabelText(field === "sourceAccountId" ? "บัญชีต้นทาง" : "บัญชีปลายทาง")).toHaveAttribute("aria-invalid", "true"));
  expect(screen.getByLabelText("จำนวนเงิน (บาท)")).toHaveValue("100.25");
  expect(screen.queryByText("private server detail")).not.toBeInTheDocument();
});

type WrapperProps = { children: ReactNode };
function Wrapper({ children }: WrapperProps) {
  return <IncomeIntentProvider><ExpenseIntentProvider><TransferIntentProvider>{children}</TransferIntentProvider></ExpenseIntentProvider></IncomeIntentProvider>;
}
it("isolates all three providers while Transfer retains one frozen retry", async () => {
  const hook = renderHook(() => ({ income: useIncomeIntent(), expense: useExpenseIntent(), transfer: useTransferIntent() }), { wrapper: Wrapper });
  const transfer = vi.fn().mockRejectedValueOnce(APIError.network()).mockResolvedValue({ id: transaction.id, version: 1 });
  const draft = { sourceAccountId: account.id, destinationAccountId: destination.id, amount: "1.00", occurredAt: "2026-09-29T10:00:00", note: "" };
  await act(async () => { await hook.result.current.transfer.start({ payload: { sourceAccountId: account.id, destinationAccountId: destination.id, amountMinor: "100", occurredAt: now }, draft, options: views }, transfer); });
  const income = vi.fn().mockResolvedValue({ id: transaction.id, version: 1 });
  await act(async () => { await hook.result.current.income.start({ payload: { destinationAccountId: account.id, categoryId: category.id, amountMinor: "100", occurredAt: now }, draft: { destinationAccountId: account.id, categoryId: category.id, amount: "1", occurredAt: now, note: "" }, options: { accounts: [account], categories: [category] } }, income); });
  expect(hook.result.current.expense.state.phase).toBe("idle");
  expect(hook.result.current.transfer.state.phase).toBe("unresolved");
  await act(async () => { await hook.result.current.transfer.retry(transfer); });
  expect(transfer.mock.calls[1]).toEqual(transfer.mock.calls[0]);
  expect(transfer.mock.calls[1][0]).toBe(transfer.mock.calls[0][0]);
  expect(Object.isFrozen(transfer.mock.calls[0][0])).toBe(true);
  expect(income).toHaveBeenCalledOnce();
});

function DeleteExistingTransfer() {
  const lifecycle = useTransactionLifecycle();
  return <button onClick={() => lifecycle?.requestDelete({ ...transaction, type: "transfer", sourceAccountId: account.id, destinationAccountId: destination.id, categoryId: null, categoryName: null })}>ลบ Transfer เดิม</button>;
}
it("admits fresh accounts/recent after lifecycle and refuses a late pre-delete Transfer read", async () => {
  const stale = Promise.withResolvers<TransferViews>();
  const existing = { ...transaction, type: "transfer", sourceAccountId: account.id, destinationAccountId: destination.id, categoryId: null, categoryName: null, note: "old transfer must stay deleted" };
  const initial: TransferViews = { ...views, recent: [existing] };
  const fresh: TransferViews = { ...views, recent: [], accounts: [{ ...account, balanceMinor: "10000" }, { ...destination, balanceMinor: "0" }] };
  const read = vi.fn().mockReturnValueOnce(stale.promise).mockResolvedValue(fresh);
  const remove = vi.fn().mockResolvedValue({ undoToken: "A".repeat(43), undoExpiresAt: "2026-09-29T03:00:10Z", serverTime: now });
  const user = userEvent.setup();
  render(<ThemeProvider initialTheme="light"><TransactionLifecycleProvider remove={remove} invalidate={vi.fn().mockResolvedValue(undefined)}>
    <DeleteExistingTransfer /><TransferIntentProvider><TransferPageContent initialViews={initial} initialNow={now} clock={() => new Date(now)} create={vi.fn().mockRejectedValue(APIError.network())} read={read} /></TransferIntentProvider>
  </TransactionLifecycleProvider></ThemeProvider>);
  await selectValue(user, screen.getByLabelText("บัญชีปลายทาง"), destination.id);
  await user.type(screen.getByLabelText("จำนวนเงิน (บาท)"), "1");
  await user.click(screen.getByRole("button", { name: "บันทึกการโอนเงิน" }));
  await user.click(await screen.findByRole("button", { name: "ตรวจรายการล่าสุด" }));
  expect(read).toHaveBeenCalledOnce();
  await user.click(screen.getByRole("button", { name: "ลบ Transfer เดิม" }));
  await user.click(screen.getByRole("button", { name: "ยืนยันลบ" }));
  await waitFor(() => expect(read).toHaveBeenCalledTimes(2));
  await screen.findByText("฿0.00");
  await act(async () => { stale.resolve(initial); await stale.promise; });
  expect(screen.queryByText("old transfer must stay deleted")).not.toBeInTheDocument();
  expect(screen.getByText("฿0.00")).toBeVisible();
  toast.close();
});
