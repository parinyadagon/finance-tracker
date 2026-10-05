import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { selectValue } from "@/test/controls";
import { clearBrowserSessionState } from "@/lib/api/browser";
import { beforeEach, expect, it, vi } from "vitest";
import { now } from "@/features/transactions/model/fixtures.test-support";
import { snapshot, detail, expenseCategory } from "./fixtures.test-support";
import { APIError } from "@/lib/api/error";
import { TransactionEditContent } from "./transaction-edit-content";

const { replace, refresh } = vi.hoisted(() => ({ replace: vi.fn(), refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace, refresh }) }));
vi.mock("@/features/transactions/api/revalidate", () => ({ invalidateTransactionViews: vi.fn() }));
beforeEach(() => vi.clearAllMocks());

it("warns about the selected account's negative balance without blocking an Income edit or losing its return query", async () => {
  const update = vi.fn().mockResolvedValue({ ...detail, version: 2 });
  const returnTo = "/transactions?search=salary&type=income";
  render(<TransactionEditContent id={detail.id} initial={{ snapshot }} returnTo={returnTo} initialNow={now} update={update} invalidate={vi.fn().mockResolvedValue(undefined)} />);
  const warning = screen.getByRole("alert");
  expect(warning).toHaveTextContent("คำเตือน: ยอดติดลบ ยังสามารถบันทึกรายการได้");
  expect(warning).toHaveTextContent("เงินสด"); expect(warning).toHaveTextContent("−฿100.00");
  expect(screen.getByRole("button", { name: "บันทึกการแก้ไข" })).toBeEnabled();
  fireEvent.click(screen.getByRole("button", { name: "บันทึกการแก้ไข" }));
  await waitFor(() => expect(replace).toHaveBeenCalledWith(returnTo));
  expect(update).toHaveBeenCalledOnce(); expect(update.mock.calls[0][1]).toMatchObject({ type: "income", version: 1 });
});

it("keeps draft and allows only an explicit retry after reading the unchanged version", async () => {
  const update = vi.fn().mockRejectedValueOnce(APIError.network()).mockResolvedValue({ ...detail, version: 2, amountMinor: "15025" });
  const read = vi.fn().mockResolvedValue(snapshot);
  render(<TransactionEditContent id={detail.id} initial={{ snapshot }} returnTo="/transactions" initialNow={now} update={update} read={read} invalidate={vi.fn().mockResolvedValue(undefined)} />);
  fireEvent.change(screen.getByLabelText("จำนวนเงิน (บาท)"), { target: { value: "150.25" } });
  fireEvent.click(screen.getByRole("button", { name: "บันทึกการแก้ไข" }));
  await screen.findByText(/ยังยืนยันผลการบันทึกไม่ได้/);
  expect(read).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "ตรวจผล / โหลดข้อมูลล่าสุด" }));
  await screen.findByText(/ตรวจแล้วข้อมูลยังเป็น version เดิม/);
  expect(screen.getByLabelText("จำนวนเงิน (บาท)" )).toHaveValue("150.25");
  expect(update).toHaveBeenCalledOnce();
  fireEvent.click(screen.getByRole("button", { name: "บันทึกการแก้ไข" }));
  await waitFor(() => expect(replace).toHaveBeenCalledWith("/transactions"));
  expect(update).toHaveBeenCalledTimes(2);
  expect(update.mock.calls[1][1]).toMatchObject({ version: 1, amountMinor: "15025" });
});

it("retries view invalidation after a confirmed save without repeating the mutation", async () => {
  const update = vi.fn().mockResolvedValue({ ...detail, version: 2 });
  const invalidate = vi.fn().mockRejectedValueOnce(new Error("PRIVATE")).mockResolvedValue(undefined);
  render(<TransactionEditContent id={detail.id} initial={{ snapshot }} returnTo="/transactions" initialNow={now} update={update} invalidate={invalidate} />);
  fireEvent.click(screen.getByRole("button", { name: "บันทึกการแก้ไข" }));
  await screen.findByText(/บันทึกสำเร็จ แต่โหลดรายการล่าสุดไม่ได้/);
  expect(screen.getByRole("button", { name: "บันทึกการแก้ไข" })).toBeDisabled();
  expect(screen.queryByText("PRIVATE")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "ลองกลับรายการอีกครั้ง" }));
  await waitFor(() => expect(replace).toHaveBeenCalledWith("/transactions"));
  expect(update).toHaveBeenCalledOnce(); expect(invalidate).toHaveBeenCalledTimes(2);
});

it("recovers an initial read failure, changes type/category and sends only the expense account direction", async () => {
  const read = vi.fn().mockResolvedValue(snapshot);
  const update = vi.fn().mockResolvedValue({ ...detail, version: 2 });
  render(<TransactionEditContent id={detail.id} initial={{ failure: { category: "unavailable", message: "อ่านไม่ได้", retryable: true, fieldErrors: {} } }} returnTo="/transactions" initialNow={now} update={update} read={read} invalidate={vi.fn().mockResolvedValue(undefined)} />);
  expect(screen.queryByLabelText("จำนวนเงิน (บาท)")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "ตรวจผล / โหลดข้อมูลล่าสุด" }));
  await screen.findByLabelText("จำนวนเงิน (บาท)");
  fireEvent.click(screen.getByRole("button", { name: "รายจ่าย" }));
  expect(screen.getByLabelText("หมวดรายจ่าย")).toHaveTextContent("เลือกหมวด");
  await selectValue(userEvent.setup(), screen.getByLabelText("หมวดรายจ่าย"), expenseCategory.id);
  fireEvent.change(screen.getByLabelText("หมายเหตุ (ไม่บังคับ)"), { target: { value: " " } });
  fireEvent.click(screen.getByRole("button", { name: "บันทึกการแก้ไข" }));
  await waitFor(() => expect(update).toHaveBeenCalledOnce());
  expect(update.mock.calls[0][1]).toEqual({ type: "expense", sourceAccountId: detail.destinationAccountId, categoryId: expenseCategory.id, amountMinor: detail.amountMinor, occurredAt: detail.occurredAt, version: 1 });
});

it("preserves validation drafts, shows safe API field messages, and focuses local invalid money", async () => {
  const update = vi.fn().mockRejectedValue(APIError.http(422, "VALIDATION_ERROR", { amountMinor: ["PRIVATE"] }, "validation-ref"));
  render(<TransactionEditContent id={detail.id} initial={{ snapshot }} returnTo="/transactions" initialNow={now} update={update} />);
  const amount = screen.getByLabelText("จำนวนเงิน (บาท)");
  fireEvent.change(amount, { target: { value: "0" } });
  fireEvent.click(screen.getByRole("button", { name: "บันทึกการแก้ไข" }));
  await waitFor(() => expect(amount).toHaveFocus()); expect(update).not.toHaveBeenCalled();
  fireEvent.change(amount, { target: { value: "150.25" } });
  fireEvent.click(screen.getByRole("button", { name: "บันทึกการแก้ไข" }));
  await screen.findByText("จำนวนเงินไม่ผ่านการตรวจสอบ");
  expect(amount).toHaveValue("150.25"); expect(screen.queryByText("PRIVATE")).not.toBeInTheDocument();
  expect(screen.getByText(/รหัสอ้างอิง: validation-ref/)).toBeVisible();
});

it.each(["read", "update"] as const)("clears data on session reset and ignores a late %s response", async (operation) => {
  let resolve!: (value: typeof snapshot & typeof detail) => void;
  const pending = new Promise<typeof snapshot & typeof detail>((done) => { resolve = done; });
  const read = vi.fn().mockReturnValue(pending), update = vi.fn().mockReturnValue(pending);
  render(<TransactionEditContent id={detail.id} initial={{ snapshot }} returnTo="/transactions" initialNow={now} update={update} read={read} />);
  fireEvent.click(screen.getByRole("button", { name: operation === "read" ? "ตรวจผล / โหลดข้อมูลล่าสุด" : "บันทึกการแก้ไข" }));
  await waitFor(() => expect(operation === "read" ? read : update).toHaveBeenCalledOnce());
  act(() => clearBrowserSessionState());
  expect(screen.queryByLabelText("จำนวนเงิน (บาท)")).not.toBeInTheDocument();
  await act(async () => resolve({ ...snapshot, ...detail, version: 2, note: "LATE PRIVATE" }));
  expect(screen.getByText(/เซสชันสิ้นสุดแล้ว/)).toBeVisible();
  expect(screen.queryByText(/LATE PRIVATE/)).not.toBeInTheDocument(); expect(replace).not.toHaveBeenCalled();
});

it("keeps an active form draft when a same-id server snapshot arrives later", () => {
  const props = { id: detail.id, returnTo: "/transactions", initialNow: now };
  const { rerender } = render(<TransactionEditContent {...props} initial={{ snapshot }} />);
  fireEvent.change(screen.getByLabelText("หมายเหตุ (ไม่บังคับ)"), { target: { value: "draft" } });
  rerender(<TransactionEditContent {...props} initial={{ snapshot: { ...snapshot, transaction: { ...detail, version: 2, note: "new server" } } }} />);
  expect(screen.getByLabelText("หมายเหตุ (ไม่บังคับ)")).toHaveValue("draft"); expect(screen.getByText("Version 1")).toBeVisible();
});

it("hydrates the original archived choices without permitting newly archived choices", () => {
  const archived = { ...snapshot, accounts: [], transaction: { ...detail, destinationAccountArchived: true, categoryArchived: true }, options: {
    accounts: snapshot.options.accounts.map(option => ({ ...option, archived: true })), categories: snapshot.options.categories.map(option => ({ ...option, archived: true })),
  } };
  render(<TransactionEditContent id={detail.id} initial={{ snapshot: archived }} returnTo="/transactions" initialNow={now} />);
  expect(screen.getByLabelText("บัญชีปลายทาง")).toHaveTextContent("เก็บถาวร — reference เดิม");
  expect(screen.getByLabelText("หมวดรายรับ")).toHaveTextContent("เก็บถาวร — reference เดิม");
  expect(screen.getByLabelText("จำนวนเงิน (บาท)")).toHaveValue("1250.75");
});

it("requires confirmation instead of offering a return that would discard a newer draft", async () => {
  const update = vi.fn().mockRejectedValue(APIError.network());
  const read = vi.fn().mockResolvedValue({ ...snapshot, transaction: { ...detail, version: 2, amountMinor: "15025" } });
  render(<TransactionEditContent id={detail.id} initial={{ snapshot }} returnTo="/transactions" initialNow={now} update={update} read={read} />);
  fireEvent.change(screen.getByLabelText("จำนวนเงิน (บาท)"), { target: { value: "150.25" } });
  fireEvent.click(screen.getByRole("button", { name: "บันทึกการแก้ไข" }));
  await screen.findByText(/ยังยืนยันผลการบันทึกไม่ได้/);
  fireEvent.change(screen.getByLabelText("หมายเหตุ (ไม่บังคับ)"), { target: { value: "newer draft" } });
  fireEvent.click(screen.getByRole("button", { name: "ตรวจผล / โหลดข้อมูลล่าสุด" }));
  await screen.findByText(/ข้อมูลล่าสุดจากระบบ · Version 2/);
  expect(screen.queryByRole("button", { name: "ใช้ผลล่าสุดและกลับรายการ" })).not.toBeInTheDocument();
  expect(screen.getByLabelText("หมายเหตุ (ไม่บังคับ)")).toHaveValue("newer draft");
  expect(screen.getByRole("button", { name: "ใช้ข้อมูลล่าสุดในฟอร์ม" })).toBeEnabled();
});

it("rejects a reload for a different transaction without exposing its fields", async () => {
  const read = vi.fn().mockResolvedValue({ ...snapshot, transaction: { ...detail, id: "55555555-5555-4555-8555-555555555555", note: "FOREIGN PRIVATE" } });
  render(<TransactionEditContent id={detail.id} initial={{ snapshot }} returnTo="/transactions" initialNow={now} read={read} />);
  fireEvent.click(screen.getByRole("button", { name: "ตรวจผล / โหลดข้อมูลล่าสุด" }));
  await screen.findByText(/อ่านข้อมูลล่าสุดไม่ได้/);
  expect(screen.queryByText("FOREIGN PRIVATE")).not.toBeInTheDocument();
  expect(screen.getByLabelText("หมายเหตุ (ไม่บังคับ)")).toHaveValue("เงินเดือน");
});

it.each([APIError.http(500, "INTERNAL_ERROR"), APIError.protocol(200), APIError.http(409, "RESOURCE_CONFLICT")])("requires a safe read after an uncertain or incomplete conflict response", async (error) => {
  const update = vi.fn().mockRejectedValue(error);
  render(<TransactionEditContent id={detail.id} initial={{ snapshot }} returnTo="/transactions" initialNow={now} update={update} />);
  fireEvent.click(screen.getByRole("button", { name: "บันทึกการแก้ไข" }));
  await screen.findByText(/ยังยืนยันผลการบันทึกไม่ได้|ข้อมูลถูกแก้จากอุปกรณ์อื่น/);
  expect(screen.getByRole("button", { name: "บันทึกการแก้ไข" })).toBeDisabled();
  expect(screen.getByRole("button", { name: "ตรวจผล / โหลดข้อมูลล่าสุด" })).toBeEnabled();
  expect(screen.getByLabelText("หมายเหตุ (ไม่บังคับ)")).toHaveValue("เงินเดือน");
});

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
