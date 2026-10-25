import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { APIError } from "@/lib/api/error";
import { account } from "@/features/transactions/model/fixtures.test-support";
import { ReconciliationProvider } from "./operation";
import { ReconciliationContent } from "./reconciliation-content";
import type { ReconciliationResult } from "./api";

const now = "2026-10-24T10:00:00Z";
describe("reconciliation form", () => {
  it("keeps an empty owner account list explicit and prevents a mutation without a selection", async () => {
    const create = vi.fn();
    render(<ReconciliationProvider create={create}><ReconciliationContent initialAccounts={[]} accountId="" invalidSelection initialNow={now} /></ReconciliationProvider>);
    await screen.findByText("บัญชีจากลิงก์ใช้ไม่ได้");
    expect(screen.getByRole("button", { name: "บันทึกการกระทบยอด" })).toBeDisabled();
    expect(screen.getByLabelText("บัญชี", { exact: true })).toHaveTextContent("เลือกบัญชี");
    expect(create).not.toHaveBeenCalled();
  });
  it("shows signed no-op receipt without a fake ID and preserves separate current balance", async () => {
    const receipt: ReconciliationResult = { status: "no-op", accountId: account.id, occurredAt: now, calculatedBalanceMinor: "-23", actualBalanceMinor: "-23", differenceMinor: "0", adjustment: null };
    const create = vi.fn().mockResolvedValue(receipt), read = vi.fn().mockResolvedValue([{ ...account, balanceMinor: "42" }]);
    render(<ReconciliationProvider create={create} read={read}><ReconciliationContent initialAccounts={[account]} accountId={account.id} invalidSelection={false} initialNow={now} read={read} /></ReconciliationProvider>);
    fireEvent.change(screen.getByLabelText("ยอดเงินจริง (บาท)"), { target: { value: "-0.23" } });
    expect(await screen.findByText("คำเตือน ยอดเงินจริงติดลบ")).toBeVisible();
    fireEvent.change(screen.getByLabelText("เหตุผล"), { target: { value: " ตรวจนับ " } });
    fireEvent.click(screen.getByText("บันทึกการกระทบยอด"));
    await screen.findByText("ไม่ได้สร้าง Adjustment หรือรหัสธุรกรรม");
    expect(screen.getByRole("status")).toHaveTextContent("ไม่พบส่วนต่าง");
    expect(screen.queryByText("แก้เหตุผล Adjustment")).not.toBeInTheDocument();
    expect(create.mock.calls[0][1]).toEqual({ actualBalanceMinor: "-23", occurredAt: now.replace("Z", ".000Z"), reason: "ตรวจนับ" });
    fireEvent.click(screen.getByText("เริ่มกระทบยอดใหม่"));
    expect(screen.getByLabelText("ยอดเงินจริง (บาท)")).toHaveValue("");
  });
  it("maps rejected tracking validation while keeping raw draft and focuses client validation errors", async () => {
    const create = vi.fn().mockRejectedValue(APIError.http(422, "VALIDATION_ERROR", { occurredAt: ["before_tracking"] }, "safe-ref"));
    render(<ReconciliationProvider create={create}><ReconciliationContent initialAccounts={[account]} accountId={account.id} invalidSelection={false} initialNow={now} /></ReconciliationProvider>);
    fireEvent.click(screen.getByText("บันทึกการกระทบยอด")); await waitFor(() => expect(screen.getByLabelText("ยอดเงินจริง (บาท)")).toHaveFocus());
    fireEvent.change(screen.getByLabelText("ยอดเงินจริง (บาท)"), { target: { value: "0" } }); fireEvent.change(screen.getByLabelText("เหตุผล"), { target: { value: " เหตุผลดิบ " } });
    fireEvent.click(screen.getByText("บันทึกการกระทบยอด"));
    await screen.findByText("ตรวจวันเวลา วันเริ่มติดตาม และเวลาปัจจุบันของเซิร์ฟเวอร์");
    await waitFor(() => expect(screen.getByLabelText("เวลา (Asia/Bangkok)", { exact: true })).toHaveFocus());
    expect(screen.getByLabelText("เหตุผล")).toHaveValue(" เหตุผลดิบ "); expect(screen.getByText("รหัสอ้างอิง: safe-ref")).toBeVisible();
  });
});
