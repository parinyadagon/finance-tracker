import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { APIError } from "@/lib/api/error";
import { clearBrowserSessionState } from "@/lib/api/browser";
import { transaction, now } from "@/features/transactions/model/fixtures.test-support";
import { AdjustmentReasonContent } from "./adjustment-reason-content";
import { TransactionEditContent } from "./transaction-edit-content";
import type { TransactionDetailResponse } from "@/lib/api/generated/ledger";

const { replace, refresh } = vi.hoisted(() => ({ replace: vi.fn(), refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace, refresh }) }));
vi.mock("@/features/transactions/api/revalidate", () => ({ invalidateTransactionViews: vi.fn() }));
const base: TransactionDetailResponse = { ...transaction, type: "adjustment", categoryId: null, categoryName: null, note: "เหตุผลเดิม", sourceAccountArchived: false, destinationAccountArchived: false, categoryArchived: false };
function draft(value: string) { fireEvent.change(screen.getByLabelText("เหตุผล"), { target: { value } }); }
describe("reason-only Adjustment editor", () => {
  it("sends only normalized reason/version and retries saved invalidation without another PATCH", async () => {
    const update = vi.fn().mockResolvedValue({ ...base, note: "ใหม่", version: 2 });
    const invalidate = vi.fn().mockRejectedValueOnce(new Error("read failed")).mockResolvedValue(undefined);
    render(<AdjustmentReasonContent transaction={base} returnTo="/transactions" update={update} invalidate={invalidate} />);
    expect(screen.queryByLabelText("จำนวนเงิน (บาท)")).not.toBeInTheDocument(); expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
    draft(" ใหม่ "); fireEvent.click(screen.getByText("บันทึกเหตุผล"));
    await screen.findByText(/บันทึกสำเร็จ แต่โหลดรายการล่าสุดไม่ได้/);
    expect(update).toHaveBeenCalledExactlyOnceWith(base, { reason: "ใหม่", version: 1 });
    fireEvent.click(screen.getByText("กลับรายการ / โหลดข้อมูลอีกครั้ง"));
    await waitFor(() => expect(invalidate).toHaveBeenCalledTimes(2)); expect(update).toHaveBeenCalledOnce();
    expect(screen.getByText("Version 2")).toBeVisible();
  });
  it("requires latest GET after unknown, keeps edited draft separately and uses latest version only after explicit choice", async () => {
    const update = vi.fn().mockRejectedValueOnce(APIError.network()).mockResolvedValue({ ...base, note: "ต่อมา", version: 3 });
    const read = vi.fn().mockResolvedValue({ ...base, version: 2, note: "ส่งแล้ว" });
    render(<AdjustmentReasonContent transaction={base} returnTo="/transactions" update={update} read={read} invalidate={async () => {}} />);
    draft("ส่งแล้ว"); fireEvent.click(screen.getByText("บันทึกเหตุผล")); await screen.findByText(/ยังยืนยันผลการบันทึกไม่ได้/);
    draft("ต่อมา"); fireEvent.click(screen.getByText("บันทึกเหตุผล")); expect(update).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByText("ตรวจผล / โหลดข้อมูลล่าสุด")); await screen.findByText("Version ล่าสุด 2");
    expect(screen.getByLabelText("เหตุผล")).toHaveValue("ต่อมา"); expect(screen.queryByText("ยอมรับข้อมูลล่าสุดมีเหตุผลนี้แล้ว")).not.toBeInTheDocument();
    fireEvent.click(screen.getByText("ใช้ version ล่าสุดและเก็บเหตุผลที่กรอก")); fireEvent.click(screen.getByText("บันทึกเหตุผล"));
    await waitFor(() => expect(update).toHaveBeenCalledTimes(2)); expect(update.mock.calls[1][1]).toEqual({ reason: "ต่อมา", version: 2 }); expect(read).toHaveBeenCalledOnce();
  });
  it("acknowledges desired observed state explicitly without claiming original request won", async () => {
    const update = vi.fn().mockRejectedValue(APIError.network()), read = vi.fn().mockResolvedValue({ ...base, version: 2, note: "ใหม่" });
    render(<AdjustmentReasonContent transaction={base} returnTo="/transactions" update={update} read={read} invalidate={async () => {}} />);
    draft("ใหม่"); fireEvent.click(screen.getByText("บันทึกเหตุผล")); await screen.findByText(/ยังยืนยันผลการบันทึกไม่ได้/);
    fireEvent.click(screen.getByText("ตรวจผล / โหลดข้อมูลล่าสุด")); fireEvent.click(await screen.findByText("ยอมรับข้อมูลล่าสุดมีเหตุผลนี้แล้ว"));
    await screen.findByText("ข้อมูลล่าสุดมีเหตุผลนี้แล้ว"); expect(update).toHaveBeenCalledOnce();
  });
  it("permits explicit retry on same version, retains unknown on read failure and ignores late save after session reset", async () => {
    let resolve!: (value: TransactionDetailResponse) => void;
    const pending = new Promise<TransactionDetailResponse>((yes) => { resolve = yes; });
    const update = vi.fn().mockRejectedValueOnce(APIError.network()).mockImplementationOnce(() => pending);
    const read = vi.fn().mockRejectedValueOnce(APIError.network()).mockResolvedValueOnce(base);
    const invalidate = vi.fn();
    render(<AdjustmentReasonContent transaction={base} returnTo="/transactions" update={update} read={read} invalidate={invalidate} />);
    draft("ใหม่"); fireEvent.click(screen.getByText("บันทึกเหตุผล")); await screen.findByText(/ยังยืนยันผลการบันทึกไม่ได้/);
    fireEvent.click(screen.getByText("ตรวจผล / โหลดข้อมูลล่าสุด")); await screen.findByText(/อ่านข้อมูลล่าสุดไม่ได้/);
    expect(screen.getByText("บันทึกเหตุผล")).toBeDisabled();
    fireEvent.click(screen.getByText("ตรวจผล / โหลดข้อมูลล่าสุด")); await screen.findByText(/ข้อมูลยังเป็น version เดิม/);
    fireEvent.click(screen.getByText("บันทึกเหตุผล")); await waitFor(() => expect(update).toHaveBeenCalledTimes(2));
    act(() => clearBrowserSessionState()); await act(async () => resolve({ ...base, version: 2, note: "ใหม่" }));
    expect(screen.queryByLabelText("เหตุผล")).not.toBeInTheDocument(); expect(invalidate).not.toHaveBeenCalled();
  });
  it("dispatches Adjustment after an initial detail failure instead of exposing ordinary conversion controls", async () => {
    const read = vi.fn().mockResolvedValue({ transaction: base, accounts: [], options: { accounts: [], categories: [] } });
    render(<TransactionEditContent id={base.id} initial={{ failure: { category: "unavailable", message: "อ่านไม่ได้", retryable: true, fieldErrors: {} } }} returnTo="/transactions" initialNow={now} read={read} />);
    fireEvent.click(screen.getByText("ตรวจผล / โหลดข้อมูลล่าสุด")); await screen.findByRole("heading", { name: "แก้เหตุผล Adjustment" });
    expect(screen.queryByLabelText("จำนวนเงิน (บาท)")).not.toBeInTheDocument(); expect(screen.getByLabelText("เหตุผล")).toHaveValue("เหตุผลเดิม");
  });
});
