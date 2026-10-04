import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { TransactionSummaryResponse } from "@/lib/api/generated/ledger";
import { transaction } from "@/features/transactions/model/fixtures.test-support";
import { RecentTransactions } from "./recent-transactions";

describe("RecentTransactions", () => {
  it.each([
    ["income", "รายรับ", "125075", "+฿1,250.75"],
    ["expense", "รายจ่าย", "125075", "−฿1,250.75"],
    ["transfer", "โอนเงิน", "125075", "฿1,250.75"],
    ["adjustment", "ปรับยอด", "100", "+฿1.00"],
    ["adjustment", "ปรับยอด", "-100", "−฿1.00"],
  ] as const)("renders %s with its exact signed amount %s", (type, label, amountMinor, expected) => {
    render(<RecentTransactions transactions={[{ ...transaction, type, amountMinor }]} />);
    const row = screen.getByRole("listitem");
    expect(within(row).getByRole("heading", { level: 3 })).toHaveTextContent(`${label} · เงินเดือน`);
    expect(within(row).getByText(expected, { exact: true })).toBeVisible();
  });

  it("keeps archived reference labels from the history response without requiring active options", () => {
    render(<RecentTransactions transactions={[{
      ...transaction, type: "transfer", categoryId: "archived-category",
      categoryName: "หมวดเก็บถาวร", sourceAccountId: "archived-source",
      sourceAccountName: "บัญชีเก็บถาวร", destinationAccountName: "บัญชีปลายทางเก็บถาวร",
    }]} />);
    expect(screen.getByRole("heading", { name: "โอนเงิน · หมวดเก็บถาวร" })).toBeVisible();
    expect(screen.getByText("บัญชีเก็บถาวร → บัญชีปลายทางเก็บถาวร", { exact: true })).toBeVisible();
  });

  it("accepts absent references and notes without exposing null or undefined", () => {
    render(<RecentTransactions transactions={[{
      ...transaction, categoryId: null, categoryName: null,
      sourceAccountId: null, sourceAccountName: null,
      destinationAccountId: null, destinationAccountName: null, note: null,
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
