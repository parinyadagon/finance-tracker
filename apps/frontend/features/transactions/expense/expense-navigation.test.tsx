import { selectValue } from "@/test/controls";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";
import { clearBrowserSessionState } from "@/lib/api/browser";
import { APIError } from "@/lib/api/error";
import { ExpensePageContent } from "./expense-page-content";
import { ExpenseIntentProvider } from "./expense-intent-provider";
import { account, category, now, transaction } from "@/features/transactions/model/fixtures.test-support";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

type ExpenseAttempt = { key: string; payload: unknown };

it("restores a lost-response intent after page navigation and replays one mutation", async () => {
  const attempts: ExpenseAttempt[] = [];
  const records = new Set<string>();
  const create = vi.fn(async (payload, key: string) => {
    attempts.push({ key, payload }); records.add(key);
    if (attempts.length === 1) throw APIError.network();
    return { id: transaction.id, version: 1 };
  });
  const user = userEvent.setup();
  const initialViews = { accounts: [account], categories: [category], recent: [] };
  const read = vi.fn().mockResolvedValue(initialViews);
  const page = <ExpensePageContent initialViews={initialViews} initialNow={now} clock={() => new Date(now)} create={create} read={read} />;
  const layout = render(<ExpenseIntentProvider>{page}</ExpenseIntentProvider>);
  await selectValue(user, screen.getByLabelText("บัญชีต้นทาง"), account.id);
  await selectValue(user, screen.getByLabelText("หมวดรายจ่าย"), category.id);
  await user.type(screen.getByLabelText("จำนวนเงิน (บาท)"), "1,250.75");
  await user.type(screen.getByLabelText("หมายเหตุ (ไม่บังคับ)"), "  เงินเดือน  ");
  await user.click(screen.getByRole("button", { name: "บันทึกรายจ่าย" }));
  await screen.findByText(/ยังยืนยันผลการบันทึกไม่ได้/);
  layout.rerender(<ExpenseIntentProvider><p>รายการ</p></ExpenseIntentProvider>);
  layout.rerender(<ExpenseIntentProvider><ExpensePageContent initialViews={{ accounts: [], categories: [], recent: [transaction] }}
    initialNow={now} clock={() => new Date(now)} create={create} read={read} /></ExpenseIntentProvider>);
  expect(screen.getByLabelText("จำนวนเงิน (บาท)")).toHaveValue("1,250.75");
  expect(screen.getByLabelText("หมายเหตุ (ไม่บังคับ)")).toHaveValue("  เงินเดือน  ");
  expect(screen.getByLabelText("จำนวนเงิน (บาท)")).toBeDisabled();
  expect(screen.getByLabelText("บัญชีต้นทาง")).toHaveTextContent(account.name);
  expect(screen.getByLabelText("หมวดรายจ่าย")).toHaveTextContent(category.name);
  await user.click(screen.getByRole("button", { name: "ตรวจผล / ลองอีกครั้ง" }));
  await screen.findByText("บันทึกรายจ่ายแล้ว");
  await waitFor(() => expect(create).toHaveBeenCalledTimes(2));
  expect(attempts[1]).toEqual(attempts[0]); expect(records.size).toBe(1);
});

type CreatedExpense = { id: string; version: number };

it("clears the unload guard synchronously on session reset and ignores a late response", async () => {
  let complete!: (result: CreatedExpense) => void;
  const create = vi.fn(() => new Promise<CreatedExpense>((resolve) => { complete = resolve; }));
  const views = { accounts: [account], categories: [category], recent: [] };
  const page = <ExpensePageContent initialViews={views} initialNow={now} clock={() => new Date(now)} create={create} read={vi.fn().mockResolvedValue(views)} />;
  const layout = render(<ExpenseIntentProvider>{page}</ExpenseIntentProvider>);
  const user = userEvent.setup();
  await selectValue(user, screen.getByLabelText("บัญชีต้นทาง"), account.id);
  await selectValue(user, screen.getByLabelText("หมวดรายจ่าย"), category.id);
  await user.type(screen.getByLabelText("จำนวนเงิน (บาท)"), "10");
  await user.click(screen.getByRole("button", { name: "บันทึกรายจ่าย" }));
  const unload = () => { const event = new Event("beforeunload", { cancelable: true }); window.dispatchEvent(event); return event.defaultPrevented; };
  expect(unload()).toBe(true);
  act(() => { clearBrowserSessionState(); expect(unload()).toBe(false); });
  layout.rerender(<ExpenseIntentProvider><p>Login</p></ExpenseIntentProvider>);
  await act(async () => complete({ id: transaction.id, version: 1 }));
  layout.rerender(<ExpenseIntentProvider>{page}</ExpenseIntentProvider>);
  expect(screen.getByLabelText("จำนวนเงิน (บาท)")).toHaveValue("");
  expect(screen.queryByText("บันทึกรายจ่ายแล้ว")).not.toBeInTheDocument();
  expect(unload()).toBe(false); expect(create).toHaveBeenCalledOnce();
});
