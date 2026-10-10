import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { TransactionSummaryResponse } from "@/lib/api/generated/ledger";
import { account, transaction } from "@/features/transactions/model/fixtures.test-support";
import { RecentTransactions } from "./recent-transactions";

describe("RecentTransactions", () => {
  it.each([
    { row: transaction, heading: "รายรับ · เงินเดือน", expected: "+฿1,250.75" },
    { row: { ...transaction, type: "expense", sourceAccountId: account.id, sourceAccountName: account.name, destinationAccountId: null, destinationAccountName: null, categoryId: "55555555-5555-4555-8555-555555555555", categoryName: "อาหาร" }, heading: "รายจ่าย · อาหาร", expected: "−฿1,250.75" },
    { row: { ...transaction, type: "transfer", sourceAccountId: "44444444-4444-4444-8444-444444444444", sourceAccountName: "ธนาคาร", categoryId: null, categoryName: null }, heading: "โอนเงิน · ไม่มีหมวดหมู่", expected: "฿1,250.75" },
    { row: { ...transaction, type: "adjustment", amountMinor: "100", categoryId: null, categoryName: null, note: "ตรวจนับเพิ่ม" }, heading: "ปรับยอด · ไม่มีหมวดหมู่", expected: "+฿1.00" },
    { row: { ...transaction, type: "adjustment", amountMinor: "100", sourceAccountId: account.id, sourceAccountName: account.name, destinationAccountId: null, destinationAccountName: null, categoryId: null, categoryName: null, note: "ตรวจนับลด" }, heading: "ปรับยอด · ไม่มีหมวดหมู่", expected: "−฿1.00" },
  ])("renders $heading with its exact amount $expected", ({ row: transactionRow, heading, expected }) => {
    render(<RecentTransactions transactions={[transactionRow]} />);
    const row = screen.getByRole("listitem");
    expect(within(row).getByRole("heading", { level: 3 })).toHaveTextContent(heading);
    expect(within(row).getByText(expected, { exact: true })).toBeVisible();
  });

  it("keeps archived reference labels from the history response without requiring active options", () => {
    render(<RecentTransactions transactions={[{
      ...transaction, type: "transfer", categoryId: null,
      categoryName: null, sourceAccountId: "44444444-4444-4444-8444-444444444444",
      sourceAccountName: "บัญชีเก็บถาวร", destinationAccountName: "บัญชีปลายทางเก็บถาวร",
    }]} />);
    expect(screen.getByRole("heading", { name: "โอนเงิน · ไม่มีหมวดหมู่" })).toBeVisible();
    expect(screen.getByText("บัญชีเก็บถาวร → บัญชีปลายทางเก็บถาวร", { exact: true })).toBeVisible();
  });

  it("accepts absent references and notes without exposing null or undefined", () => {
    render(<RecentTransactions transactions={[{
      ...transaction, categoryId: null, categoryName: null,
      sourceAccountId: null, sourceAccountName: null,
      destinationAccountName: null, note: null,
    }]} />);
    expect(screen.getByRole("heading", { name: "รายรับ · ไม่มีหมวดหมู่" })).toBeVisible();
    expect(screen.getByRole("listitem")).not.toHaveTextContent(/null|undefined|→/);
  });

  it("shows an empty state without inventing a zero-value transaction", () => {
    render(<RecentTransactions transactions={[]} />);
    expect(screen.getByText("ยังไม่มีรายการ", { exact: true })).toBeVisible();
    expect(screen.getByText("บันทึกรายการแรกเพื่อเริ่มติดตามธุรกรรม")).toBeVisible();
    expect(screen.queryByRole("list")).not.toBeInTheDocument();
    expect(screen.queryByText(/฿0\.00/)).not.toBeInTheDocument();
  });

  it("preserves API order and a single semantic list with full long names and notes", () => {
    const name = "A".repeat(80);
    const categoryName = "ก".repeat(50);
    const note = "n".repeat(500);
    const rows: TransactionSummaryResponse[] = Array.from({ length: 20 }, (_, index) => ({
      ...transaction, id: `row-${index}`, categoryName,
      destinationAccountName: name, note: `${index}: ${note}`.slice(0, 500),
      amountMinor: "99999999999999",
    }));
    render(<RecentTransactions transactions={rows} />);
    expect(screen.getAllByRole("list")).toHaveLength(1);
    const items = screen.getAllByRole("listitem");
    expect(items).toHaveLength(20);
    items.forEach((row, index) => {
      expect(within(row).getAllByRole("heading", { level: 3 })).toHaveLength(1);
      expect(within(row).getByText(name, { exact: true })).toBeVisible();
      expect(within(row).getByText(`${index}: ${note}`.slice(0, 500), { exact: true })).toBeVisible();
      expect(within(row).getByText("+฿999,999,999,999.99", { exact: true })).toBeVisible();
    });
  });

  it("renders Bangkok midnight and Gregorian year while retaining the source instant", () => {
    render(<RecentTransactions transactions={[{ ...transaction, occurredAt: "2026-12-31T17:00:00Z" }]} />);
    const time = screen.getByText("01/01/2027 00:00", { exact: true });
    expect(time.tagName).toBe("TIME");
    expect(time).toHaveAttribute("datetime", "2026-12-31T17:00:00Z");
    expect(time.parentElement).toHaveTextContent("(Asia/Bangkok)");
  });
});
