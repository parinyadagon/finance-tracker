import { render, screen, within } from "@testing-library/react";
import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { TransactionFilterOptionsResponse, TransactionSummaryResponse } from "@/lib/api/generated/ledger";
import { TransactionListView } from "@/features/transactions/list/transaction-list-view";
import { parseTransactionQuery } from "@/features/transactions/list/query";
import { account, category, transaction } from "@/features/transactions/model/fixtures.test-support";
import { AccountBalances, RecentTransactions } from "./recent-transactions";

it("renders a backend-compatible decrease as minus THB in real SSR", () => {
  const html = renderToStaticMarkup(<RecentTransactions transactions={[{
    ...transaction, type: "adjustment", amountMinor: "1000",
    sourceAccountId: transaction.destinationAccountId,
    sourceAccountName: transaction.destinationAccountName,
    destinationAccountId: null, destinationAccountName: null,
    categoryId: null, categoryName: null, note: "ตรวจนับลด",
  }]} />);
  expect(html).toContain("−฿10.00");
});

const destinationId = "44444444-4444-4444-8444-444444444444";
const expenseCategoryId = "55555555-5555-4555-8555-555555555555";
const options: TransactionFilterOptionsResponse = {
  accounts: [
    { id: account.id, name: "เงินสดเก็บถาวร", type: "cash", archived: true },
    { id: destinationId, name: "ธนาคารเก็บถาวร", type: "bank", archived: true },
  ],
  categories: [
    { id: category.id, name: "เงินเดือนเก็บถาวร", type: "income", archived: true },
    { id: expenseCategoryId, name: "อาหารเก็บถาวร", type: "expense", archived: true },
  ],
};
const income: TransactionSummaryResponse = {
  ...transaction, destinationAccountName: "เงินสดเก็บถาวร", categoryName: "เงินเดือนเก็บถาวร", note: null,
};
const decrease: TransactionSummaryResponse = {
  ...income, type: "adjustment", sourceAccountId: account.id, sourceAccountName: "เงินสดเก็บถาวร",
  destinationAccountId: null, destinationAccountName: null, categoryId: null, categoryName: null, note: "ตรวจนับลด",
};
type AmountScenario = { name: string; row: TransactionSummaryResponse; expected: [string, string, string] };
const scenarios: AmountScenario[] = [
  { name: "income", row: income, expected: ["+฿0.01", "+฿10.00", "+฿999,999,999,999.99"] },
  { name: "expense", row: { ...decrease, type: "expense", categoryId: expenseCategoryId, categoryName: "อาหารเก็บถาวร", note: null }, expected: ["−฿0.01", "−฿10.00", "−฿999,999,999,999.99"] },
  { name: "transfer", row: { ...decrease, type: "transfer", destinationAccountId: destinationId, destinationAccountName: "ธนาคารเก็บถาวร", note: null }, expected: ["฿0.01", "฿10.00", "฿999,999,999,999.99"] },
  { name: "adjustment decrease", row: decrease, expected: ["−฿0.01", "−฿10.00", "−฿999,999,999,999.99"] },
  { name: "adjustment increase", row: { ...income, type: "adjustment", categoryId: null, categoryName: null, note: "ตรวจนับเพิ่ม" }, expected: ["+฿0.01", "+฿10.00", "+฿999,999,999,999.99"] },
];
type AmountView = { name: string; accountLabel: string; categoryLabel: string; view: (rows: TransactionSummaryResponse[]) => ReactElement };
const views: AmountView[] = [
  { name: "recent", accountLabel: "เงินสดเก็บถาวร", categoryLabel: "เงินเดือนเก็บถาวร", view: (rows) => <RecentTransactions transactions={rows} /> },
  { name: "full list", accountLabel: "เงินสดเก็บถาวร (เก็บถาวร)", categoryLabel: "เงินเดือนเก็บถาวร (เก็บถาวร)", view: (rows) => <TransactionListView
    values={parseTransactionQuery(new URLSearchParams()).values}
    state={{ kind: "ready", options, page: { items: rows, total: String(rows.length), page: 1, pageSize: 20, hasNextPage: false } }}
    pending={false} canRetry={false} invalidFields={[]} resultRef={null} failureRef={null}
    onApply={() => {}} onReset={() => {}} onRetry={() => {}} onPage={() => {}} onChange={() => {}} onRangeChange={() => {}}
  /> },
];

describe.each(views)("$name transaction amounts", ({ view, accountLabel, categoryLabel }) => {
  describe.each(scenarios)("$name", ({ row, expected }) => {
    it.each([
      { amountMinor: "1", expectedIndex: 0 },
      { amountMinor: "1000", expectedIndex: 1 },
      { amountMinor: "99999999999999", expectedIndex: 2 },
    ])("renders positive magnitude $amountMinor in SSR and the component", ({ amountMinor, expectedIndex }) => {
      const text = expected[expectedIndex];
      const element = view([{ ...row, amountMinor }]);
      const html = document.createElement("div");
      html.innerHTML = renderToStaticMarkup(element);
      expect(html.querySelector("li .tabular-nums")?.textContent).toBe(text);

      render(element);
      const item = screen.getByRole("listitem");
      expect(within(item).getByText(text, { exact: true })).toBeVisible();
      expect(item).not.toHaveTextContent(/null|undefined/);
    });
  });

  it("preserves archived labels, nullable category references and adjustment reasons", () => {
    render(view([decrease]));
    const item = screen.getByRole("listitem");
    expect(item).toHaveTextContent("ไม่มีหมวดหมู่");
    expect(within(item).getByText(accountLabel, { exact: true })).toBeVisible();
    expect(item).toHaveTextContent("ตรวจนับลด");
    expect(item).not.toHaveTextContent(/null|undefined|→/);
  });

  it("preserves the archived category label on income", () => {
    render(view([income]));
    expect(screen.getByRole("listitem")).toHaveTextContent(categoryLabel);
  });
});

it("preserves signed account balances independently of transaction direction", () => {
  render(<AccountBalances accounts={[{ ...account, balanceMinor: "-1" }]} />);
  expect(screen.getByText("−฿0.01", { exact: true })).toBeVisible();
  expect(screen.getByText("คำเตือน: ยอดติดลบ ยังสามารถบันทึกรายการได้")).toBeVisible();
});
