import { selectValue } from "@/test/controls";
import { act, render as renderBase, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { APIError } from "@/lib/api/error";
import { IncomePageContent } from "./income-page-content";
import { IncomeIntentProvider } from "./income-intent-provider";
import { account, category, now, payload, transaction } from "@/features/transactions/model/fixtures.test-support";

const { refresh, push } = vi.hoisted(() => ({ refresh: vi.fn(), push: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh, push }) }));

const initialViews = { accounts: [account], categories: [category], recent: [] };
const updatedViews = { ...initialViews, accounts: [{ ...account, balanceMinor: "115075", hasBeenUsed: true }], recent: [transaction] };
const clock = () => new Date(now);
const render = (view: ReactNode) => renderBase(view, { wrapper: IncomeIntentProvider });

async function fillIncome(user: ReturnType<typeof userEvent.setup>) {
  await selectValue(user, screen.getByLabelText("บัญชีปลายทาง"), account.id);
  await selectValue(user, screen.getByLabelText("หมวดรายรับ"), category.id);
  await user.type(screen.getByLabelText("จำนวนเงิน (บาท)"), "1,250.75");
  await user.type(screen.getByLabelText("หมายเหตุ (ไม่บังคับ)"), "เงินเดือน");
}

type CreatedIncome = { id: string; version: number };

describe("IncomePageContent", () => {
  it.each(["date", "time"] as const)("focuses a missing %s without losing the rest of the Income draft", async (part) => {
    const save = vi.fn(); const user = userEvent.setup();
    render(<IncomePageContent initialViews={initialViews} initialNow={now} clock={clock} create={save} />);
    await fillIncome(user);
    const date = screen.getByLabelText("วันที่ (Asia/Bangkok)");
    const time = screen.getByLabelText("เวลา (Asia/Bangkok)");
    if (part === "date") await user.click(screen.getByRole("button", { name: "ล้างวันที่ธุรกรรม" }));
    else await user.click(screen.getByRole("button", { name: "ล้างเวลาธุรกรรม" }));
    await user.click(screen.getByRole("button", { name: "บันทึกรายรับ" }));
    await waitFor(() => expect(part === "date" ? date : time).toHaveFocus());
    expect(screen.getByLabelText("จำนวนเงิน (บาท)")).toHaveValue("1,250.75");
    if (part === "date") expect(time).toHaveValue("10:00:00");
    else expect(date).toHaveTextContent("29 กันยายน 2026");
    expect(save).not.toHaveBeenCalled();
  });
  it("saves exact Income payload and refreshes server-derived recent rows and balance", async () => {
    const save = vi.fn().mockResolvedValue({ id: transaction.id, version: 1 });
    const read = vi.fn().mockResolvedValue(updatedViews);
    const user = userEvent.setup();
    render(<IncomePageContent initialViews={initialViews} initialNow={now} clock={clock} create={save} read={read} />);
    expect(screen.queryByRole("button", { name: "โหลดตัวเลือกอีกครั้ง" })).not.toBeInTheDocument();
    expect(screen.getByLabelText("เวลา (Asia/Bangkok)")).toHaveValue("10:00:00");
    await fillIncome(user);
    await user.click(screen.getByRole("button", { name: "บันทึกรายรับ" }));
    await waitFor(() => expect(save).toHaveBeenCalledOnce());
    expect(save.mock.calls[0][0]).toEqual(payload);
    expect(save.mock.calls[0][1]).toMatch(/^[A-Za-z0-9._~:-]{16,128}$/);
    expect(await screen.findByText("บันทึกรายรับแล้ว")).toBeVisible();
    expect(await screen.findByText("฿1,150.75")).toBeVisible();
    expect(screen.getByText("+฿1,250.75")).toBeVisible();
    expect(read).toHaveBeenCalledOnce();
    expect(refresh).toHaveBeenCalled();
    expect(screen.getByLabelText("จำนวนเงิน (บาท)")).toHaveValue("");
  });
  it("freezes an uncertain draft and resolves it by replaying the same key and payload before starting a new intent", async () => {
    const save = vi.fn().mockRejectedValueOnce(APIError.network()).mockResolvedValue({ id: transaction.id, version: 1 });
    const read = vi.fn().mockResolvedValue(updatedViews);
    const user = userEvent.setup();
    render(<IncomePageContent initialViews={initialViews} initialNow={now} clock={clock} create={save} read={read} />);
    await fillIncome(user);
    await user.click(screen.getByRole("button", { name: "บันทึกรายรับ" }));
    expect(await screen.findByText(/ยังยืนยันผลการบันทึกไม่ได้/)).toBeVisible();
    for (const label of ["บัญชีปลายทาง", "หมวดรายรับ", "จำนวนเงิน (บาท)", "เวลา (Asia/Bangkok)", "หมายเหตุ (ไม่บังคับ)"]) {
      expect(screen.getByLabelText(label)).toBeDisabled();
    }
    await user.click(screen.getByRole("button", { name: "บันทึกรายรับ" }));
    expect(save).toHaveBeenCalledOnce();
    expect(read).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "ตรวจผล / ลองอีกครั้ง" }));
    await screen.findByText("บันทึกรายรับแล้ว");
    expect(save.mock.calls[1]).toEqual(save.mock.calls[0]);
    expect(read).toHaveBeenCalledOnce();
    await fillIncome(user);
    await user.click(screen.getByRole("button", { name: "บันทึกรายรับ" }));
    await waitFor(() => expect(save).toHaveBeenCalledTimes(3));
    expect(save.mock.calls[2][1]).not.toBe(save.mock.calls[0][1]);
  });
  it("keeps the draft, focuses server amount validation and gives a corrected intent a new key", async () => {
    const save = vi.fn().mockRejectedValueOnce(APIError.http(422, "VALIDATION_ERROR", { amountMinor: ["invalid"] }, "safe-amount"))
      .mockResolvedValue({ id: transaction.id, version: 1 });
    const user = userEvent.setup();
    render(<IncomePageContent initialViews={initialViews} initialNow={now} clock={clock} create={save} read={vi.fn().mockResolvedValue(updatedViews)} />);
    await fillIncome(user);
    await user.click(screen.getByRole("button", { name: "บันทึกรายรับ" }));
    const amount = screen.getByLabelText("จำนวนเงิน (บาท)");
    await waitFor(() => expect(amount).toHaveFocus());
    expect(amount).toHaveAttribute("aria-invalid", "true");
    expect(amount).toHaveValue("1,250.75");
    expect(screen.getByLabelText("หมายเหตุ (ไม่บังคับ)")).toHaveValue("เงินเดือน");
    expect(amount).toBeEnabled();
    await user.clear(amount); await user.type(amount, "10.00");
    await user.click(screen.getByRole("button", { name: "บันทึกรายรับ" }));
    await waitFor(() => expect(save).toHaveBeenCalledTimes(2));
    expect(save.mock.calls[1][0].amountMinor).toBe("1000");
    expect(save.mock.calls[1][1]).not.toBe(save.mock.calls[0][1]);
  });
  it("does not infer a successful intent from recent rows and preserves references until replay resolves it", async () => {
    const save = vi.fn().mockRejectedValueOnce(APIError.network()).mockResolvedValue({ id: transaction.id, version: 1 });
    const read = vi.fn().mockResolvedValue({ accounts: [], categories: [], recent: [transaction] });
    const user = userEvent.setup();
    render(<IncomePageContent initialViews={initialViews} initialNow={now} clock={clock} create={save} read={read} />);
    await fillIncome(user); await user.click(screen.getByRole("button", { name: "บันทึกรายรับ" }));
    await user.click(await screen.findByRole("button", { name: "ตรวจรายการล่าสุด" }));
    await screen.findByText("+฿1,250.75");
    expect(screen.queryByText("บันทึกรายรับแล้ว")).not.toBeInTheDocument();
    expect(screen.getByLabelText("บัญชีปลายทาง")).toHaveTextContent("เงินสด");
    expect(screen.getByLabelText("หมวดรายรับ")).toHaveTextContent("เงินเดือน");
    expect(screen.getByLabelText("จำนวนเงิน (บาท)")).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "ตรวจผล / ลองอีกครั้ง" }));
    await screen.findByText("บันทึกรายรับแล้ว");
    expect(save.mock.calls[1]).toEqual(save.mock.calls[0]);
  });
  it("explains missing options and reloads active references without clearing the draft", async () => {
    const user = userEvent.setup();
    const read = vi.fn().mockResolvedValue(initialViews);
    render(<IncomePageContent initialViews={{ ...initialViews, categories: [] }} initialNow={now} clock={clock} read={read} />);
    expect(screen.getByText("ไม่มีหมวดรายรับที่ใช้งาน")).toBeVisible();
    expect(screen.getByRole("button", { name: "บันทึกรายรับ" })).toBeDisabled();
    await user.type(screen.getByLabelText("จำนวนเงิน (บาท)"), "50.25");
    await user.click(screen.getByRole("button", { name: "โหลดตัวเลือกอีกครั้ง" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "บันทึกรายรับ" })).toBeEnabled());
    expect(screen.getByLabelText("จำนวนเงิน (บาท)")).toHaveValue("50.25");
    await user.click(screen.getByLabelText("หมวดรายรับ"));
    expect(await screen.findByRole("option", { name: "เงินเดือน" })).toBeVisible();
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("button", { name: "โหลดตัวเลือกอีกครั้ง" })).not.toBeInTheDocument();
  });
  it("routes the Expense tab through the existing navigation without submitting Income", async () => {
    const save = vi.fn();
    const user = userEvent.setup();
    render(<IncomePageContent initialViews={initialViews} initialNow={now} clock={clock} create={save} />);
    await user.click(screen.getByRole("tab", { name: "รายจ่าย" }));
    expect(push).toHaveBeenCalledWith("/transactions/new?type=expense");
    expect(save).not.toHaveBeenCalled();
  });
  it("can reload stale references after rejection without resubmitting or clearing the draft", async () => {
    const save = vi.fn().mockRejectedValue(APIError.http(422, "VALIDATION_ERROR", { destinationAccountId: ["inactive"] }));
    const read = vi.fn().mockResolvedValue(initialViews);
    const user = userEvent.setup();
    render(<IncomePageContent initialViews={initialViews} initialNow={now} clock={clock} create={save} read={read} />);
    await fillIncome(user);
    await user.click(screen.getByRole("button", { name: "บันทึกรายรับ" }));
    await user.click(await screen.findByRole("button", { name: "โหลดตัวเลือกอีกครั้ง" }));
    await waitFor(() => expect(read).toHaveBeenCalledOnce());
    expect(save).toHaveBeenCalledOnce();
    expect(screen.getByLabelText("จำนวนเงิน (บาท)")).toHaveValue("1,250.75");
    expect(screen.getByLabelText("หมายเหตุ (ไม่บังคับ)")).toHaveValue("เงินเดือน");
  });
  it("locks all fields during a pending request and prevents repeated submission", async () => {
    let complete!: (result: CreatedIncome) => void;
    const save = vi.fn(() => new Promise<CreatedIncome>((resolve) => { complete = resolve; }));
    const user = userEvent.setup();
    render(<IncomePageContent initialViews={initialViews} initialNow={now} clock={clock} create={save} read={vi.fn().mockResolvedValue(updatedViews)} />);
    await fillIncome(user);
    const submit = screen.getByRole("button", { name: "บันทึกรายรับ" });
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
    render(<IncomePageContent initialViews={initialViews} initialNow={now} clock={clock} create={save} read={read} />);
    await fillIncome(user); await user.click(screen.getByRole("button", { name: "บันทึกรายรับ" }));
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
    render(<IncomePageContent initialViews={initialViews} initialNow={now} clock={clock} create={save} read={vi.fn().mockResolvedValue(updatedViews)} />);
    await fillIncome(user); await user.click(screen.getByRole("button", { name: "บันทึกรายรับ" }));
    for (let attempt = 0; attempt < 3; attempt++) {
      const retry = await screen.findByRole("button", { name: "ตรวจผล / ลองอีกครั้ง" });
      await waitFor(() => expect(retry).toBeEnabled());
      expect(screen.getByLabelText("จำนวนเงิน (บาท)")).toBeDisabled();
      await user.click(retry);
    }
    await screen.findByText("บันทึกรายรับแล้ว");
    for (const call of save.mock.calls) expect(call).toEqual(save.mock.calls[0]);
  });
  it("preserves a conflicting intent and does not replace its key after checking recent rows", async () => {
    const save = vi.fn().mockRejectedValue(APIError.http(409, "IDEMPOTENCY_CONFLICT", {}, "safe-conflict"));
    const read = vi.fn().mockResolvedValue(updatedViews);
    const user = userEvent.setup();
    render(<IncomePageContent initialViews={initialViews} initialNow={now} clock={clock} create={save} read={read} />);
    await fillIncome(user); await user.click(screen.getByRole("button", { name: "บันทึกรายรับ" }));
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
  it("focuses repeated client validation without locking the invalid draft", async () => {
    const save = vi.fn();
    const user = userEvent.setup();
    render(<IncomePageContent initialViews={initialViews} initialNow={now} clock={clock} create={save} />);
    await fillIncome(user);
    const amount = screen.getByLabelText("จำนวนเงิน (บาท)");
    await user.clear(amount); await user.type(amount, "0");
    for (let attempt = 0; attempt < 2; attempt++) {
      await user.click(screen.getByRole("button", { name: "บันทึกรายรับ" }));
      await waitFor(() => expect(amount).toHaveFocus());
      expect(amount).toBeEnabled();
      expect(amount).toHaveValue("0");
    }
    expect(save).not.toHaveBeenCalled();
  });
});
