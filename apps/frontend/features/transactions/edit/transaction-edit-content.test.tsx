import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { now } from "@/features/transactions/model/fixtures.test-support";
import { snapshot, detail } from "./fixtures.test-support";
import { APIError } from "@/lib/api/error";
import { TransactionEditContent } from "./transaction-edit-content";

const { replace, refresh } = vi.hoisted(() => ({ replace: vi.fn(), refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace, refresh }) }));
vi.mock("@/features/transactions/api/revalidate", () => ({ invalidateTransactionViews: vi.fn() }));
beforeEach(() => vi.clearAllMocks());

it("hydrates fields/version, saves exact changes, invalidates views and restores the list query", async () => {
  const update = vi.fn().mockResolvedValue({ ...detail, amountMinor: "15025", version: 2 });
  const invalidate = vi.fn().mockResolvedValue(undefined);
  render(<TransactionEditContent id={detail.id} initial={{ snapshot }} returnTo="/transactions?search=coffee&page=2" initialNow={now} update={update} invalidate={invalidate} />);
  expect(screen.getByLabelText("จำนวนเงิน (บาท)")).toHaveValue("1250.75");
  expect(screen.getByLabelText("หมายเหตุ (ไม่บังคับ)")).toHaveValue("เงินเดือน");
  expect(screen.getByText("Version 1")).toBeVisible();
  fireEvent.change(screen.getByLabelText("จำนวนเงิน (บาท)"), { target: { value: "150.25" } });
  fireEvent.click(screen.getByRole("button", { name: "บันทึกการแก้ไข" }));
  await waitFor(() => expect(update).toHaveBeenCalledWith(detail.id, expect.objectContaining({ type: "income", amountMinor: "15025", version: 1 }), expect.any(AbortSignal)));
  await waitFor(() => expect(replace).toHaveBeenCalledWith("/transactions?search=coffee&page=2"));
  expect(invalidate).toHaveBeenCalledOnce();
  expect(refresh).toHaveBeenCalledOnce();
});

it("checks a lost-response commit before retry and accepts its latest result without another PATCH", async () => {
  const latest = { ...detail, version: 2, amountMinor: "15025" };
  const update = vi.fn().mockRejectedValue(APIError.network());
  const read = vi.fn().mockRejectedValueOnce(APIError.network()).mockResolvedValue({ ...snapshot, transaction: latest });
  const invalidate = vi.fn().mockResolvedValue(undefined);
  render(<TransactionEditContent id={detail.id} initial={{ snapshot }} returnTo="/transactions?page=3" initialNow={now} update={update} read={read} invalidate={invalidate} />);
  fireEvent.change(screen.getByLabelText("จำนวนเงิน (บาท)"), { target: { value: "150.25" } });
  fireEvent.click(screen.getByRole("button", { name: "บันทึกการแก้ไข" }));
  await screen.findByText("ยังยืนยันผลการบันทึกไม่ได้ กรุณาอ่านข้อมูลล่าสุดก่อนส่งอีกครั้ง");
  expect(screen.getByRole("button", { name: "บันทึกการแก้ไข" })).toBeDisabled();
  expect(screen.getByLabelText("จำนวนเงิน (บาท)")).toHaveValue("150.25");
  fireEvent.click(screen.getByRole("button", { name: "ตรวจผล / โหลดข้อมูลล่าสุด" }));
  await waitFor(() => expect(read).toHaveBeenCalledTimes(1));
  await screen.findByText("อ่านข้อมูลล่าสุดไม่ได้ กรุณาลองอ่านอีกครั้งก่อนบันทึก");
  expect(screen.getByRole("button", { name: "บันทึกการแก้ไข" })).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "ตรวจผล / โหลดข้อมูลล่าสุด" }));
  await screen.findByRole("button", { name: "ใช้ผลล่าสุดและกลับรายการ" });
  expect(update).toHaveBeenCalledOnce();
  expect(read).toHaveBeenCalledTimes(2);
  fireEvent.click(screen.getByRole("button", { name: "ใช้ผลล่าสุดและกลับรายการ" }));
  await waitFor(() => expect(replace).toHaveBeenCalledWith("/transactions?page=3"));
  expect(update).toHaveBeenCalledOnce();
  expect(invalidate).toHaveBeenCalledOnce();
});

it("preserves a conflict draft and requires confirmation before replacing it with latest fields", async () => {
  const latest = { ...detail, version: 2, amountMinor: "20000", note: "อีกอุปกรณ์" };
  const update = vi.fn().mockRejectedValue(APIError.http(409, "RESOURCE_CONFLICT", {}, "conflict-ref", undefined, latest));
  render(<TransactionEditContent id={detail.id} initial={{ snapshot }} returnTo="/transactions" initialNow={now} update={update} />);
  fireEvent.change(screen.getByLabelText("จำนวนเงิน (บาท)"), { target: { value: "150.25" } });
  fireEvent.change(screen.getByLabelText("หมายเหตุ (ไม่บังคับ)"), { target: { value: "draft ของฉัน" } });
  fireEvent.click(screen.getByRole("button", { name: "บันทึกการแก้ไข" }));
  await screen.findByText("ข้อมูลถูกแก้จากอุปกรณ์อื่น กรุณาตรวจข้อมูลล่าสุดก่อนตัดสินใจใหม่");
  expect(screen.getByLabelText("จำนวนเงิน (บาท)")).toHaveValue("150.25");
  expect(screen.getByLabelText("หมายเหตุ (ไม่บังคับ)")).toHaveValue("draft ของฉัน");
  expect(screen.getByText("อีกอุปกรณ์")).toBeVisible();
  expect(screen.getByRole("button", { name: "บันทึกการแก้ไข" })).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "ใช้ข้อมูลล่าสุดในฟอร์ม" }));
  expect(screen.getByRole("alertdialog")).toBeVisible();
  expect(screen.getByLabelText("จำนวนเงิน (บาท)")).toHaveValue("150.25");
  fireEvent.click(screen.getByRole("button", { name: "เก็บค่าที่กรอก" }));
  expect(screen.getByLabelText("จำนวนเงิน (บาท)")).toHaveValue("150.25");
  fireEvent.click(screen.getByRole("button", { name: "ใช้ข้อมูลล่าสุดในฟอร์ม" }));
  fireEvent.click(screen.getByRole("button", { name: "ยืนยันแทนค่าฟอร์ม" }));
  await waitFor(() => expect(screen.getByLabelText("จำนวนเงิน (บาท)")).toHaveValue("200.00"));
  expect(screen.getByLabelText("หมายเหตุ (ไม่บังคับ)")).toHaveValue("อีกอุปกรณ์");
  expect(screen.getByText("Version 2")).toBeVisible();
  expect(update).toHaveBeenCalledOnce();
});
