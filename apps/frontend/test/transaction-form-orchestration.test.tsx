import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { APIError } from "@/lib/api/error";
import { IncomePageContent } from "@/features/transactions/income/income-page-content";
import { IncomeIntentProvider } from "@/features/transactions/income/income-intent-provider";
import { ExpensePageContent } from "@/features/transactions/expense/expense-page-content";
import { ExpenseIntentProvider } from "@/features/transactions/expense/expense-intent-provider";
import { account, category, now, transaction } from "@/features/transactions/model/fixtures.test-support";
import { selectValue } from "@/test/controls";

const { refresh } = vi.hoisted(() => ({ refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh, push: vi.fn() }) }));

const views = { accounts: [account], categories: [category], recent: [] };
type CreatedTransaction = { id: string; version: number };
const cases = [
  { type: "income", accountLabel: "บัญชีปลายทาง", accountField: "destinationAccountId", categoryLabel: "หมวดรายรับ", submit: "บันทึกรายรับ", success: "บันทึกรายรับแล้ว" },
  { type: "expense", accountLabel: "บัญชีต้นทาง", accountField: "sourceAccountId", categoryLabel: "หมวดรายจ่าย", submit: "บันทึกรายจ่าย", success: "บันทึกรายจ่ายแล้ว" },
] as const;

describe.each(cases)("$type form orchestration contract", (operation) => {
  beforeEach(() => refresh.mockClear());
  function mount(create = vi.fn().mockResolvedValue({ id: transaction.id, version: 1 }), read = vi.fn().mockResolvedValue(views), clock = () => new Date(now)) {
    const props = { initialViews: views, initialNow: now, create, read, clock };
    return render(operation.type === "income"
      ? <IncomeIntentProvider><IncomePageContent {...props} /></IncomeIntentProvider>
      : <ExpenseIntentProvider><ExpensePageContent {...props} /></ExpenseIntentProvider>);
  }

  async function fill(user: ReturnType<typeof userEvent.setup>) {
    await selectValue(user, screen.getByLabelText(operation.accountLabel), account.id);
    await selectValue(user, screen.getByLabelText(operation.categoryLabel), category.id);
    await user.type(screen.getByLabelText("จำนวนเงิน (บาท)"), "12.50");
    await user.type(screen.getByLabelText("หมายเหตุ (ไม่บังคับ)"), "  raw draft  ");
  }

  it("focuses amount on entry and resets with the consume clock and pre-reload account", async () => {
    let clockValue = now;
    let complete: (value: CreatedTransaction) => void = () => {};
    const create = vi.fn(() => new Promise<CreatedTransaction>((resolve) => { complete = resolve; }));
    const otherAccount = { ...account, id: "44444444-4444-4444-8444-444444444444", name: "บัญชีอื่น" };
    const read = vi.fn().mockResolvedValue({ ...views, accounts: [account, otherAccount], preferences: { lastAccountId: otherAccount.id, categoryIds: [] } });
    const user = userEvent.setup();
    mount(create, read, () => new Date(clockValue));
    await waitFor(() => expect(screen.getByLabelText("จำนวนเงิน (บาท)")).toHaveFocus());
    await fill(user);
    await user.click(screen.getByRole("button", { name: operation.submit }));
    clockValue = "2026-09-29T03:01:02.000Z";
    await act(async () => complete({ id: transaction.id, version: 1 }));
    await screen.findByText(operation.success);
    await waitFor(() => expect(read).toHaveBeenCalledOnce());
    expect(refresh).toHaveBeenCalledOnce();
    expect(screen.getByLabelText("จำนวนเงิน (บาท)")).toHaveValue("");
    expect(screen.getByLabelText("หมายเหตุ (ไม่บังคับ)")).toHaveValue("");
    expect(screen.getByLabelText("เวลา (Asia/Bangkok)")).toHaveValue("10:01:02");
    expect(screen.getByLabelText(operation.accountLabel)).toHaveTextContent(account.name);
  });

  it.each(["account", "categoryId", "amountMinor", "occurredAt", "note"])("maps server %s rejection and focuses the matching field on repeated rejection", async (field) => {
    const serverField = field === "account" ? operation.accountField : field;
    const create = vi.fn().mockRejectedValue(APIError.http(422, "VALIDATION_ERROR", { [serverField]: ["invalid"] }));
    const read = vi.fn().mockResolvedValue(views);
    const user = userEvent.setup();
    mount(create, read);
    await fill(user);
    const label = field === "account" ? operation.accountLabel : field === "categoryId" ? operation.categoryLabel : field === "amountMinor" ? "จำนวนเงิน (บาท)" : field === "occurredAt" ? "เวลา (Asia/Bangkok)" : "หมายเหตุ (ไม่บังคับ)";
    for (let attempt = 1; attempt <= 2; attempt++) {
      await user.click(screen.getByRole("button", { name: operation.submit }));
      await waitFor(() => expect(create).toHaveBeenCalledTimes(attempt));
      await waitFor(() => expect(screen.getByLabelText(label)).toHaveFocus());
      expect(screen.getByLabelText(label)).toHaveAttribute("aria-invalid", "true");
      expect(screen.getByLabelText("จำนวนเงิน (บาท)")).toHaveValue("12.50");
      expect(screen.getByLabelText("หมายเหตุ (ไม่บังคับ)")).toHaveValue("  raw draft  ");
      expect(screen.getByLabelText("จำนวนเงิน (บาท)")).toBeEnabled();
    }
    expect(create.mock.calls[0][1]).not.toBe(create.mock.calls[1][1]);
    expect(read).not.toHaveBeenCalled();
  });

  it("preserves unresolved options and draft across failed and successful reads and replays only explicitly", async () => {
    const create = vi.fn().mockRejectedValueOnce(APIError.network()).mockResolvedValue({ id: transaction.id, version: 1 });
    const read = vi.fn().mockRejectedValueOnce(APIError.network()).mockResolvedValue({ accounts: [], categories: [], recent: [] });
    const user = userEvent.setup();
    mount(create, read);
    await fill(user);
    await user.click(screen.getByRole("button", { name: operation.submit }));
    await screen.findByText(/ยังยืนยันผลการบันทึกไม่ได้/);
    await user.click(screen.getByRole("button", { name: "ตรวจรายการล่าสุด" }));
    await screen.findByText("โหลดข้อมูลล่าสุดไม่ได้");
    for (let attempt = 0; attempt < 2; attempt++) {
      expect(screen.getByLabelText(operation.accountLabel)).toHaveTextContent(account.name);
      expect(screen.getByLabelText(operation.categoryLabel)).toHaveTextContent(category.name);
      expect(screen.getByLabelText("จำนวนเงิน (บาท)")).toHaveValue("12.50");
      expect(screen.getByLabelText("จำนวนเงิน (บาท)")).toBeDisabled();
      expect(create).toHaveBeenCalledOnce();
      if (attempt === 0) {
        await user.click(screen.getByRole("button", { name: "ตรวจรายการล่าสุด" }));
        await waitFor(() => expect(read).toHaveBeenCalledTimes(2));
      }
    }
    await user.click(screen.getByRole("button", { name: "ตรวจผล / ลองอีกครั้ง" }));
    await screen.findByText(operation.success);
    expect(create.mock.calls[1]).toEqual(create.mock.calls[0]);
  });

  it("uses account-first validation order even when server errors arrive in reverse order", async () => {
    const create = vi.fn().mockRejectedValue(APIError.http(422, "VALIDATION_ERROR", {
      note: ["invalid"], occurredAt: ["invalid"], amountMinor: ["invalid"], categoryId: ["invalid"], [operation.accountField]: ["invalid"],
    }));
    const user = userEvent.setup();
    mount(create);
    await fill(user);
    await user.click(screen.getByRole("button", { name: operation.submit }));
    await waitFor(() => expect(screen.getByLabelText(operation.accountLabel)).toHaveFocus());
    for (const label of [operation.accountLabel, operation.categoryLabel, "จำนวนเงิน (บาท)", "เวลา (Asia/Bangkok)", "หมายเหตุ (ไม่บังคับ)"]) {
      expect(screen.getByLabelText(label)).toHaveAttribute("aria-invalid", "true");
    }
  });

  it("admits only one reload in the same turn and keeps the unresolved intent locked", async () => {
    let complete: (value: typeof views) => void = () => {};
    const read = vi.fn(() => new Promise<typeof views>((resolve) => { complete = resolve; }));
    const create = vi.fn().mockRejectedValue(APIError.network());
    const user = userEvent.setup();
    mount(create, read);
    await fill(user);
    await user.click(screen.getByRole("button", { name: operation.submit }));
    await screen.findByText(/ยังยืนยันผลการบันทึกไม่ได้/);
    const reload = screen.getByRole("button", { name: "ตรวจรายการล่าสุด" });
    act(() => { reload.click(); reload.click(); });
    expect(read).toHaveBeenCalledOnce();
    expect(screen.getByLabelText("จำนวนเงิน (บาท)")).toBeDisabled();
    await act(async () => complete(views));
    expect(screen.getByLabelText("จำนวนเงิน (บาท)")).toHaveValue("12.50");
    expect(screen.getByLabelText("จำนวนเงิน (บาท)")).toBeDisabled();
    expect(create).toHaveBeenCalledOnce();
  });
});
