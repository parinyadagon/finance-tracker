import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";
import type { TransactionDetailResponse } from "@/lib/api/generated/ledger";
import { APIError } from "@/lib/api/error";
import { account, now } from "@/features/transactions/model/fixtures.test-support";
import { detail, snapshot, expenseCategory } from "./fixtures.test-support";
import { changeEditType, editFormSchema, editOptions, editValues, matchesDraft, matchesEdit, type EditFormInput } from "./edit-schema";
import { TransactionEditContent } from "./transaction-edit-content";

const { replace } = vi.hoisted(() => ({ replace: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace, refresh: vi.fn() }) }));
vi.mock("@/features/transactions/api/revalidate", () => ({ invalidateTransactionViews: vi.fn().mockResolvedValue(undefined) }));
const destination = { ...account, id: "55555555-5555-4555-8555-555555555555", name: "ธนาคาร" };
const transfer: TransactionDetailResponse = { ...detail, type: "transfer", sourceAccountId: account.id, sourceAccountName: account.name, destinationAccountId: destination.id, destinationAccountName: destination.name, categoryId: null, categoryName: null, note: null, occurredAt: "2026-09-29T03:00:00.123456Z" };
const references = { ...snapshot, accounts: [account, destination], options: { ...snapshot.options, accounts: [...snapshot.options.accounts, { id: destination.id, name: destination.name, type: destination.type, archived: false }] } };
const targets: EditFormInput["type"][] = ["income", "expense", "transfer"];

for (const from of targets) for (const to of targets) {
  if (from === to) continue;
  it(`maps ${from} to ${to} with explicit roles, no stale fields and exact unchanged instant`, () => {
    const original = { ...transfer, type: from, categoryId: from === "transfer" ? null : from === "income" ? detail.categoryId : expenseCategory.id };
    const draft = changeEditType(editValues(original), to);
    const selected = to === "income" ? { ...draft, categoryId: detail.categoryId } : to === "expense" ? { ...draft, categoryId: expenseCategory.id } : { ...draft, sourceAccountId: account.id, destinationAccountId: destination.id };
    const result = editFormSchema({ ...references, transaction: original }, () => new Date(now)).parse(selected);
    expect(result).toMatchObject({ type: to, amountMinor: transfer.amountMinor, occurredAt: transfer.occurredAt });
    if (to === "income") { expect(result).toHaveProperty("destinationAccountId"); expect(result).not.toHaveProperty("sourceAccountId"); }
    if (to === "expense") { expect(result).toHaveProperty("sourceAccountId"); expect(result).not.toHaveProperty("destinationAccountId"); }
    if (to === "transfer") { expect(result).not.toHaveProperty("categoryId"); expect(result).toMatchObject({ sourceAccountId: account.id, destinationAccountId: destination.id }); }
  });
}

it("retains both archived originals with separate fallback labels and permits swapping roles", () => {
  const original = { ...transfer, sourceAccountArchived: true, destinationAccountArchived: true };
  const historical = { transaction: original, accounts: [], options: { accounts: [], categories: [] } };
  expect(editOptions(historical, "transfer").accounts).toEqual([
    { id: account.id, name: `${account.name} (เก็บถาวร — reference เดิม)` },
    { id: destination.id, name: `${destination.name} (เก็บถาวร — reference เดิม)` },
  ]);
  const schema = editFormSchema(historical, () => new Date(now));
  expect(schema.parse({ ...editValues(original), sourceAccountId: destination.id, destinationAccountId: account.id })).toMatchObject({ sourceAccountId: destination.id, destinationAccountId: account.id });
  const foreign = { ...historical, options: { ...historical.options, accounts: [{ id: "foreign", name: "archived", type: "cash", archived: true }] } };
  expect(editFormSchema(foreign, () => new Date(now)).safeParse({ ...editValues(original), destinationAccountId: "foreign" }).success).toBe(false);
});

it("validates both tracking bounds and distinct roles while preserving precision only for unchanged wall time", () => {
  const current = { ...references, transaction: transfer, accounts: [account, { ...destination, trackingStartDate: "2026-09-30" }] };
  expect(editFormSchema(current, () => new Date(now)).safeParse(editValues(transfer)).success).toBe(false);
  const schema = editFormSchema({ ...references, transaction: transfer }, () => new Date(now));
  expect(schema.safeParse({ ...editValues(transfer), destinationAccountId: account.id }).success).toBe(false);
  expect(schema.parse({ ...editValues(transfer), occurredAt: "2026-09-29T09:59:00" }).occurredAt).toBe("2026-09-29T02:59:00.000Z");
  expect(matchesDraft(editValues(transfer), transfer, transfer)).toBe(true);
  const command = schema.parse(editValues(transfer));
  expect(matchesEdit(command, transfer)).toBe(true);
  expect(matchesEdit(command, { ...transfer, destinationAccountId: account.id })).toBe(false);
  expect(matchesDraft({ ...editValues(transfer), type: "transfer", sourceAccountId: account.id, destinationAccountId: account.id }, transfer, transfer)).toBe(false);
  expect(matchesEdit(command, { ...transfer, categoryId: detail.categoryId })).toBe(false);
});

it("edits Transfer through both visible account bindings with no category or extra PATCH fields", async () => {
  const update = vi.fn().mockResolvedValue({ ...transfer, version: 2 });
  render(<TransactionEditContent id={transfer.id} initial={{ snapshot: { ...references, transaction: transfer } }} initialNow={now} returnTo="/transactions" update={update} />);
  expect(screen.getByLabelText("บัญชีต้นทาง")).toHaveTextContent(account.name);
  expect(screen.getByLabelText("บัญชีปลายทาง")).toHaveTextContent(destination.name);
  expect(screen.queryByLabelText(/หมวด/)).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "บันทึกการแก้ไข" }));
  await waitFor(() => expect(update).toHaveBeenCalledOnce());
  expect(update.mock.calls[0][1]).toEqual({ type: "transfer", sourceAccountId: account.id, destinationAccountId: destination.id, amountMinor: transfer.amountMinor, occurredAt: transfer.occurredAt, version: 1 });
});

it("resolves an unknown committed Transfer PATCH by latest read without mutation replay", async () => {
  const updated = { ...transfer, version: 2, amountMinor: "15000" };
  const update = vi.fn().mockRejectedValue(APIError.network());
  const read = vi.fn().mockResolvedValue({ ...references, transaction: updated });
  const user = userEvent.setup();
  render(<TransactionEditContent id={transfer.id} initial={{ snapshot: { ...references, transaction: transfer } }} initialNow={now} returnTo="/transactions" update={update} read={read} />);
  const amount = screen.getByLabelText("จำนวนเงิน (บาท)");
  await user.clear(amount); await user.type(amount, "150");
  await user.click(screen.getByRole("button", { name: "บันทึกการแก้ไข" }));
  await screen.findByText(/ยังยืนยันผลการบันทึกไม่ได้/);
  await user.click(screen.getByRole("button", { name: "ตรวจผล / โหลดข้อมูลล่าสุด" }));
  await user.click(await screen.findByRole("button", { name: "ใช้ผลล่าสุดและกลับรายการ" }));
  expect(update).toHaveBeenCalledOnce(); expect(read).toHaveBeenCalledOnce();
});

it("shows a conflict whose latest type became Transfer and replaces the form only after confirmation", async () => {
  const update = vi.fn().mockRejectedValue(APIError.http(409, "RESOURCE_CONFLICT", {}, "conflict", undefined, { ...transfer, version: 2 }));
  const user = userEvent.setup();
  render(<TransactionEditContent id={detail.id} initial={{ snapshot: references }} initialNow={now} returnTo="/transactions" update={update} />);
  await user.click(screen.getByRole("button", { name: "บันทึกการแก้ไข" }));
  await screen.findByText(/ข้อมูลถูกแก้จากอุปกรณ์อื่น/);
  if (!screen.queryByText("ข้อมูลล่าสุดจากระบบ · Version 2")) throw new Error("latest Transfer conflict missing");
  await user.click(screen.getByRole("button", { name: "ใช้ข้อมูลล่าสุดในฟอร์ม" }));
  await user.click(screen.getByRole("button", { name: "ยืนยันแทนค่าฟอร์ม" }));
  expect(screen.queryByLabelText(/หมวด/)).not.toBeInTheDocument();
  expect(screen.getByLabelText("บัญชีต้นทาง")).toHaveTextContent(account.name);
  expect(screen.getByLabelText("บัญชีปลายทาง")).toHaveTextContent(destination.name);
  expect(update).toHaveBeenCalledOnce();
});

it.each(["sourceAccountId", "destinationAccountId"] as const)("retains Transfer draft and maps rejected edit %s to that role", async (role) => {
  const update = vi.fn().mockRejectedValue(APIError.http(422, "VALIDATION_ERROR", { [role]: ["private reference data"] }));
  const user = userEvent.setup();
  render(<TransactionEditContent id={transfer.id} initial={{ snapshot: { ...references, transaction: transfer } }} initialNow={now} returnTo="/transactions" update={update} />);
  await user.click(screen.getByRole("button", { name: "บันทึกการแก้ไข" }));
  await waitFor(() => expect(screen.getByLabelText(role === "sourceAccountId" ? "บัญชีต้นทาง" : "บัญชีปลายทาง")).toHaveAttribute("aria-invalid", "true"));
  expect(screen.getByLabelText("จำนวนเงิน (บาท)")).toHaveValue("1250.75");
  expect(screen.queryByText("private reference data")).not.toBeInTheDocument();
});

it("replaces a Transfer draft with latest Expense only after explicit confirmation", async () => {
  const latest = { ...detail, type: "expense", sourceAccountId: account.id, sourceAccountName: account.name, destinationAccountId: null, destinationAccountName: null, categoryId: expenseCategory.id, categoryName: expenseCategory.name, version: 2 };
  const update = vi.fn().mockRejectedValue(APIError.http(409, "RESOURCE_CONFLICT", {}, "conflict", undefined, latest));
  const user = userEvent.setup();
  render(<TransactionEditContent id={transfer.id} initial={{ snapshot: { ...references, transaction: transfer } }} initialNow={now} returnTo="/transactions" update={update} />);
  await user.click(screen.getByRole("button", { name: "บันทึกการแก้ไข" }));
  await screen.findByText("ข้อมูลล่าสุดจากระบบ · Version 2");
  expect(screen.getByLabelText("บัญชีปลายทาง")).toHaveTextContent(destination.name);
  await user.click(screen.getByRole("button", { name: "ใช้ข้อมูลล่าสุดในฟอร์ม" }));
  await user.click(screen.getByRole("button", { name: "ยืนยันแทนค่าฟอร์ม" }));
  expect(screen.queryByLabelText("บัญชีปลายทาง")).not.toBeInTheDocument();
  expect(screen.getByLabelText("หมวดรายจ่าย")).toHaveTextContent(expenseCategory.name);
  expect(update).toHaveBeenCalledOnce();
});
