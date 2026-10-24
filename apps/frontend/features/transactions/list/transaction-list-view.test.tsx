import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { TransactionListView } from "./transaction-list-view";
import { parseTransactionQuery } from "./query";
import { categoryId, expenseCategoryId, listOptions, listPage, sameNameCategoryOptions } from "./fixtures.test-support";
import { selectValue } from "@/test/controls";

const callbacks = { onApply: vi.fn(), onReset: vi.fn(), onRetry: vi.fn(), onPage: vi.fn(), onChange: vi.fn(), onRangeChange: vi.fn(), resultRef: null, failureRef: null };
describe("Transaction list presentation", () => {
  it("links Income/Expense/Transfer and reason-only Adjustment edit with the committed list query", () => {
    const item = listPage("edit").items[0];
    render(<TransactionListView {...callbacks} query="search=coffee&page=2" values={parseTransactionQuery(new URLSearchParams()).values} pending={false} canRetry invalidFields={[]}
      state={{ kind: "ready", options: listOptions, page: { ...listPage("edit"), items: [{ ...item, type: "income" }, { ...item, id: "expense", type: "expense" }, { ...item, id: "transfer", type: "transfer" }, { ...item, id: "adjustment", type: "adjustment" }] } }} />);
    const links = screen.getAllByRole("link", { name: /แก้ไขรายการ/ });
    expect(links).toHaveLength(4);
    expect(links[3]).toHaveAttribute("href", "/transactions/adjustment/edit?returnTo=%2Ftransactions%3Fsearch%3Dcoffee%26page%3D2");
    expect(links[0]).toHaveAttribute("href", `/transactions/${item.id}/edit?returnTo=%2Ftransactions%3Fsearch%3Dcoffee%26page%3D2`);
  });
  it("uses shadcn popup selects for all five filters and preserves contract defaults and deep page sizes", async () => {
    const onChange = vi.fn();
    const user = userEvent.setup();
    render(<TransactionListView {...callbacks} onChange={onChange} values={parseTransactionQuery(new URLSearchParams("pageSize=3")).values} pending={false} canRetry invalidFields={[]}
      state={{ kind: "ready", options: listOptions, page: listPage("controls") }} />);
    for (const label of ["ประเภท", "บัญชี", "หมวดหมู่", "เรียงลำดับ", "รายการต่อหน้า"]) {
      expect(screen.getByRole("combobox", { name: label }).tagName).toBe("BUTTON");
    }
    expect(screen.getByLabelText("รายการต่อหน้า")).toHaveTextContent("3");
    await selectValue(user, screen.getByLabelText("รายการต่อหน้า"), "50");
    expect(onChange).toHaveBeenLastCalledWith("pageSize", "50");
  });
  it.each([["sort", "เรียงลำดับ", "newest"], ["pageSize", "รายการต่อหน้า", "20"]])("maps the default popup item to the contract value for %s", async (field, label, expected) => {
    const onChange = vi.fn(); const user = userEvent.setup();
    render(<TransactionListView {...callbacks} onChange={onChange} values={parseTransactionQuery(new URLSearchParams("sort=oldest&pageSize=3")).values} pending={false} canRetry invalidFields={[]}
      state={{ kind: "ready", options: listOptions, page: listPage("default") }} />);
    await selectValue(user, screen.getByLabelText(label), "");
    expect(onChange).toHaveBeenLastCalledWith(field, expected);
  });
  it("distinguishes same-name categories by type while preserving IDs, order, archived suffix and account labels", async () => {
    render(<TransactionListView {...callbacks} values={parseTransactionQuery(new URLSearchParams()).values} pending={false} canRetry invalidFields={[]}
      state={{ kind: "ready", options: sameNameCategoryOptions, page: listPage("ชื่อซ้ำ") }} />);
    const user = userEvent.setup();
    await user.click(screen.getByLabelText("หมวดหมู่"));
    const categories = await screen.findAllByRole("option");
    expect(categories.map((option) => option.textContent)).toEqual([
      "ทั้งหมด", "อื่น ๆ — รายรับ", "อื่น ๆ — รายจ่าย", "อาหาร — รายจ่าย (เก็บถาวร)",
    ]);
    expect(categories[1]).toHaveAttribute("data-value", categoryId);
    expect(categories[2]).toHaveAttribute("data-value", expenseCategoryId);
    await user.keyboard("{Escape}");
    await user.click(screen.getByLabelText("บัญชี"));
    expect(await screen.findByRole("option", { name: "เงินสดเดิม (เก็บถาวร)" })).toBeInTheDocument();
  });
  it("shows archived labels and source/destination direction for both adjustment signs", () => {
    const plus = { ...listPage("ตรวจนับเพิ่ม").items[0], id: "plus", type: "adjustment", categoryId: null, categoryName: null, amountMinor: "100" };
    const minus = { ...plus, id: "minus", note: "ตรวจนับลด", sourceAccountId: plus.destinationAccountId, sourceAccountName: plus.destinationAccountName, destinationAccountId: null, destinationAccountName: null, amountMinor: "200" };
    const transfer = { ...minus, id: "transfer", type: "transfer", destinationAccountId: "destination", destinationAccountName: "ปลายทาง", note: "โอนเงิน" };
    render(<TransactionListView {...callbacks} values={parseTransactionQuery(new URLSearchParams()).values} pending={false} canRetry invalidFields={[]}
      state={{ kind: "ready", options: listOptions, page: { items: [plus, minus, transfer], total: "3", page: 1, pageSize: 20, hasNextPage: false } }} />);
    expect(screen.getByText("+฿1.00")).toBeVisible();
    expect(screen.getByText("−฿2.00")).toBeVisible();
    expect(screen.getByText("฿2.00", { exact: true })).toBeVisible();
    expect(screen.getByText("เงินสดเดิม (เก็บถาวร) → ปลายทาง")).toBeVisible();
    expect(screen.getByText("ตรวจนับลด")).toBeVisible();
    expect(screen.getAllByRole("listitem")).toHaveLength(3);
    expect(screen.getByRole("link", { name: /แก้ไขรายการโอนเงิน/ })).toHaveAttribute("href", expect.stringContaining("/transactions/transfer/edit"));
  });
  it("uses labeled keyboard controls, empty actions and safe error props without a transport", async () => {
    const values = parseTransactionQuery(new URLSearchParams("search=ไม่มี")).values;
    render(<TransactionListView {...callbacks} values={values} pending={false} canRetry invalidFields={[]}
      state={{ kind: "ready", options: listOptions, page: { items: [], total: "0", page: 1, pageSize: 20, hasNextPage: false } }} />);
    expect(screen.getByText("ไม่พบรายการที่ตรงกับตัวกรอง")).toBeVisible();
    const user = userEvent.setup();
    const apply = screen.getByRole("button", { name: "ค้นหาและกรอง" });
    apply.focus(); await user.keyboard("{Enter}");
    expect(callbacks.onApply).toHaveBeenCalledOnce();
    expect(screen.getByRole("button", { name: "หน้าถัดไป" })).toBeDisabled();
    expect(within(screen.getByRole("region", { name: "ผลการค้นหา" })).getByRole("link", { name: "เพิ่มรายการ" })).toHaveAttribute("href", "/transactions/new");
  });
});
