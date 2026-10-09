import { selectValue } from "@/test/controls";
import { act, render as renderBase, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";
import { APIError } from "@/lib/api/error";
import { ExpensePageContent } from "./expense-page-content";
import { ExpenseIntentProvider } from "./expense-intent-provider";
import { account, category, now, transaction } from "@/features/transactions/model/fixtures.test-support";

const { refresh } = vi.hoisted(() => ({ refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));

const initialViews = { accounts: [account], categories: [category], recent: [] };
const updatedViews = { ...initialViews, accounts: [{ ...account, balanceMinor: "115075", hasBeenUsed: true }], recent: [transaction] };
const clock = () => new Date(now);
const render = (view: ReactNode) => renderBase(view, { wrapper: ExpenseIntentProvider });

async function fillExpense(user: ReturnType<typeof userEvent.setup>) {
  await selectValue(user, screen.getByLabelText("บัญชีต้นทาง"), account.id);
  await selectValue(user, screen.getByLabelText("หมวดรายจ่าย"), category.id);
  await user.type(screen.getByLabelText("จำนวนเงิน (บาท)"), "1,250.75");
  await user.type(screen.getByLabelText("หมายเหตุ (ไม่บังคับ)"), "เงินเดือน");
}

  it("keeps the draft, focuses server amount validation and gives a corrected intent a new key", async () => {
    const save = vi.fn().mockRejectedValueOnce(APIError.http(422, "VALIDATION_ERROR", { amountMinor: ["invalid"] }, "safe-amount"))
      .mockResolvedValue({ id: transaction.id, version: 1 });
    const user = userEvent.setup();
    render(<ExpensePageContent initialViews={initialViews} initialNow={now} clock={clock} create={save} read={vi.fn().mockResolvedValue(updatedViews)} />);
    await fillExpense(user);
    await user.click(screen.getByRole("button", { name: "บันทึกรายจ่าย" }));
    const amount = screen.getByLabelText("จำนวนเงิน (บาท)");
    await waitFor(() => expect(amount).toHaveFocus());
    expect(amount).toHaveAttribute("aria-invalid", "true");
    expect(amount).toHaveValue("1,250.75");
    expect(screen.getByLabelText("หมายเหตุ (ไม่บังคับ)")).toHaveValue("เงินเดือน");
    expect(amount).toBeEnabled();
    await user.clear(amount); await user.type(amount, "10.00");
    await user.click(screen.getByRole("button", { name: "บันทึกรายจ่าย" }));
    await waitFor(() => expect(save).toHaveBeenCalledTimes(2));
    expect(save.mock.calls[1][0].amountMinor).toBe("1000");
    expect(save.mock.calls[1][1]).not.toBe(save.mock.calls[0][1]);
  });

  type CreatedExpense = { id: string; version: number };

it("locks all fields during a pending request and prevents repeated submission", async () => {
    let complete!: (result: CreatedExpense) => void;
    const save = vi.fn(() => new Promise<CreatedExpense>((resolve) => { complete = resolve; }));
    const user = userEvent.setup();
    render(<ExpensePageContent initialViews={initialViews} initialNow={now} clock={clock} create={save} read={vi.fn().mockResolvedValue(updatedViews)} />);
    await fillExpense(user);
    const submit = screen.getByRole("button", { name: "บันทึกรายจ่าย" });
    await user.click(submit);
    await waitFor(() => expect(save).toHaveBeenCalledOnce());
    for (const control of screen.getAllByRole("combobox")) expect(control).toBeDisabled();
    expect(screen.getByLabelText("จำนวนเงิน (บาท)")).toBeDisabled();
    expect(screen.getByLabelText("เวลา (Asia/Bangkok)")).toBeDisabled();
    expect(screen.getByLabelText("หมายเหตุ (ไม่บังคับ)")).toBeDisabled();
    await user.click(submit);
    expect(save).toHaveBeenCalledOnce();
    await act(async () => complete({ id: transaction.id, version: 1 }));
    expect(screen.getByLabelText("จำนวนเงิน (บาท)")).toBeEnabled();
  });

  it("retries only reads after a confirmed save whose refresh failed", async () => {
    const save = vi.fn().mockResolvedValue({ id: transaction.id, version: 1 });
    const read = vi.fn().mockRejectedValueOnce(APIError.network()).mockResolvedValue(updatedViews);
    const user = userEvent.setup();
    render(<ExpensePageContent initialViews={initialViews} initialNow={now} clock={clock} create={save} read={read} />);
    await fillExpense(user); await user.click(screen.getByRole("button", { name: "บันทึกรายจ่าย" }));
    expect(await screen.findByText("บันทึกสำเร็จ แต่โหลดรายการและยอดใหม่ไม่ได้")).toBeVisible();
    expect(screen.getByLabelText("จำนวนเงิน (บาท)")).toHaveValue("");
    await user.click(screen.getByRole("button", { name: "โหลดข้อมูลอีกครั้ง" }));
    expect(await screen.findByText("+฿1,250.75")).toBeVisible();
    expect(save).toHaveBeenCalledOnce();
    expect(read).toHaveBeenCalledTimes(2);
  });

  it("keeps the same intent after protocol, service and CSRF failures while resolving", async () => {
    const save = vi.fn().mockRejectedValueOnce(APIError.protocol(201))
      .mockRejectedValueOnce(APIError.http(503, "INTERNAL_ERROR", {}, "safe-503"))
      .mockRejectedValueOnce(APIError.http(403, "CSRF_INVALID", {}, "safe-csrf"))
      .mockResolvedValue({ id: transaction.id, version: 1 });
    const user = userEvent.setup();
    render(<ExpensePageContent initialViews={initialViews} initialNow={now} clock={clock} create={save} read={vi.fn().mockResolvedValue(updatedViews)} />);
    await fillExpense(user); await user.click(screen.getByRole("button", { name: "บันทึกรายจ่าย" }));
    for (let attempt = 0; attempt < 3; attempt++) {
      const retry = await screen.findByRole("button", { name: "ตรวจผล / ลองอีกครั้ง" });
      await waitFor(() => expect(retry).toBeEnabled());
      expect(screen.getByLabelText("จำนวนเงิน (บาท)")).toBeDisabled();
      await user.click(retry);
    }
    await screen.findByText("บันทึกรายจ่ายแล้ว");
    for (const call of save.mock.calls) expect(call).toEqual(save.mock.calls[0]);
  });

  it("preserves a conflicting intent and does not replace its key after checking recent rows", async () => {
    const save = vi.fn().mockRejectedValue(APIError.http(409, "IDEMPOTENCY_CONFLICT", {}, "safe-conflict"));
    const read = vi.fn().mockResolvedValue(updatedViews);
    const user = userEvent.setup();
    render(<ExpensePageContent initialViews={initialViews} initialNow={now} clock={clock} create={save} read={read} />);
    await fillExpense(user); await user.click(screen.getByRole("button", { name: "บันทึกรายจ่าย" }));
    expect(await screen.findByText(/คำขอบันทึกนี้ขัดแย้ง/)).toBeVisible();
    expect(screen.getByText("รหัสอ้างอิง: safe-conflict")).toBeVisible();
    await user.click(screen.getByRole("button", { name: "ตรวจรายการล่าสุด" }));
    await screen.findByText("+฿1,250.75");
    await user.click(screen.getByRole("button", { name: "ตรวจผล / ลองอีกครั้ง" }));
    await waitFor(() => expect(save).toHaveBeenCalledTimes(2));
    expect(save.mock.calls[1]).toEqual(save.mock.calls[0]);
    expect(screen.getByLabelText("จำนวนเงิน (บาท)")).toHaveValue("1,250.75");
    expect(screen.getByLabelText("จำนวนเงิน (บาท)")).toBeDisabled();
  });
