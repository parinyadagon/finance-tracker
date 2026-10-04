import { selectValue } from "@/test/controls";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";
import { ExpensePageContent } from "./expense-page-content";
import { ExpenseIntentProvider } from "./expense-intent-provider";
import { account, category, now, transaction } from "@/features/transactions/model/fixtures.test-support";

const { push } = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), push }) }));
const expenseCategory = { ...category, name: "อาหาร" };
const initialViews = { accounts: [{ ...account, balanceMinor: "115075" }], categories: [expenseCategory], recent: [] };

it("creates Expense and refreshes the server balance without changing Income fields", async () => {
  const create = vi.fn().mockResolvedValue({ id: transaction.id, version: 1 });
  const read = vi.fn().mockResolvedValue({ ...initialViews, accounts: [{ ...account, balanceMinor: "90050" }] });
  render(<ExpenseIntentProvider><ExpensePageContent initialViews={initialViews} initialNow={now} clock={() => new Date(now)} create={create} read={read} /></ExpenseIntentProvider>);
  expect(screen.queryByRole("button", { name: "โหลดตัวเลือกอีกครั้ง" })).not.toBeInTheDocument();
  const user = userEvent.setup();
  await selectValue(user, screen.getByLabelText("บัญชีต้นทาง"), account.id);
  await selectValue(user, screen.getByLabelText("หมวดรายจ่าย"), category.id);
  await user.type(screen.getByLabelText("จำนวนเงิน (บาท)"), "250.25");
  await user.click(screen.getByRole("button", { name: "บันทึกรายจ่าย" }));
  await screen.findByText("บันทึกรายจ่ายแล้ว");
  expect(create).toHaveBeenCalledWith({ sourceAccountId: account.id, categoryId: category.id, amountMinor: "25025", occurredAt: now }, expect.any(String));
  await waitFor(() => expect(read).toHaveBeenCalledOnce());
  await screen.findByText(/900\.50/);
  expect(screen.queryByLabelText("บัญชีปลายทาง")).not.toBeInTheDocument();
});

it("routes the Income tab without submitting Expense", async () => {
  const create = vi.fn();
  const user = userEvent.setup();
  render(<ExpenseIntentProvider><ExpensePageContent initialViews={initialViews} initialNow={now} create={create} /></ExpenseIntentProvider>);
  await user.click(screen.getByRole("tab", { name: "รายรับ" }));
  expect(push).toHaveBeenCalledWith("/transactions/new");
  expect(create).not.toHaveBeenCalled();
});

it("offers reference reload only in the missing-options alert and preserves the Expense draft", async () => {
  const read = vi.fn().mockResolvedValue(initialViews);
  const user = userEvent.setup();
  render(<ExpenseIntentProvider><ExpensePageContent initialViews={{ ...initialViews, categories: [] }} initialNow={now} read={read} /></ExpenseIntentProvider>);
  await user.type(screen.getByLabelText("จำนวนเงิน (บาท)"), "50.25");
  await user.click(screen.getByRole("button", { name: "โหลดตัวเลือกอีกครั้ง" }));
  await waitFor(() => expect(screen.getByRole("button", { name: "บันทึกรายจ่าย" })).toBeEnabled());
  expect(screen.getByLabelText("จำนวนเงิน (บาท)")).toHaveValue("50.25");
  expect(screen.queryByRole("button", { name: "โหลดตัวเลือกอีกครั้ง" })).not.toBeInTheDocument();
});

it("shows the remembered account, frequent categories and money keyboard focus on entry", async () => {
  const frequent = { ...expenseCategory, id: "frequent", name: "เดินทาง" };
  const other = { ...account, id: "other", name: "ธนาคาร" };
  const views = { ...initialViews, accounts: [account, other], categories: [expenseCategory, frequent], preferences: { lastAccountId: other.id, categoryIds: [frequent.id, category.id] } };
  render(<ExpenseIntentProvider><ExpensePageContent initialViews={views} initialNow={now} /></ExpenseIntentProvider>);
  expect(screen.getByLabelText("บัญชีต้นทาง")).toHaveTextContent("ธนาคาร");
  const user = userEvent.setup();
  await user.click(screen.getByLabelText("หมวดรายจ่าย"));
  const options = await screen.findAllByRole("option");
  expect(options.filter((option) => ["อาหาร", "เดินทาง"].includes(option.textContent!)).map((option) => option.textContent)).toEqual(["เดินทาง", "อาหาร"]);
  await user.keyboard("{Escape}");
  expect(screen.getByLabelText("หมวดรายจ่าย")).toHaveTextContent("เลือกหมวดรายจ่าย");
  const amount = screen.getByLabelText("จำนวนเงิน (บาท)");
  expect(amount).toHaveAttribute("inputmode", "decimal");
  // Opening the category popup deliberately moves focus from the amount.
  expect(screen.getByLabelText("หมวดรายจ่าย")).toHaveFocus();
});

it("warns about a negative balance without blocking Expense submission", async () => {
  const create = vi.fn().mockResolvedValue({ id: transaction.id, version: 1 });
  const views = { ...initialViews, accounts: [account] };
  render(<ExpenseIntentProvider><ExpensePageContent initialViews={views} initialNow={now} clock={() => new Date(now)} create={create} read={vi.fn().mockResolvedValue(views)} /></ExpenseIntentProvider>);
  expect(screen.getByText("คำเตือน: ยอดติดลบ ยังสามารถบันทึกรายการได้")).toBeVisible();
  const user = userEvent.setup();
  await selectValue(user, screen.getByLabelText("บัญชีต้นทาง"), account.id);
  await selectValue(user, screen.getByLabelText("หมวดรายจ่าย"), category.id);
  await user.type(screen.getByLabelText("จำนวนเงิน (บาท)"), "250.25");
  await user.click(screen.getByRole("button", { name: "บันทึกรายจ่าย" }));
  await screen.findByText("บันทึกรายจ่ายแล้ว");
  expect(create).toHaveBeenCalledOnce();
});
