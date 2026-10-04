import type { TransactionPageResponse, TransactionFilterOptionsResponse } from "@/lib/api/generated/ledger";
import { transaction } from "@/features/transactions/model/fixtures.test-support";

export const accountId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
export const categoryId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
export const listOptions: TransactionFilterOptionsResponse = {
  accounts: [{ id: accountId, name: "เงินสดเดิม", type: "cash", archived: true }],
  categories: [{ id: categoryId, name: "เงินเดือนเดิม", type: "income", archived: true }],
};
export const expenseCategoryId = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
export const sameNameCategoryOptions: TransactionFilterOptionsResponse = {
  ...listOptions,
  categories: [
    { id: categoryId, name: "อื่น ๆ", type: "income", archived: false },
    { id: expenseCategoryId, name: "อื่น ๆ", type: "expense", archived: false },
    { id: "dddddddd-dddd-4ddd-8ddd-dddddddddddd", name: "อาหาร", type: "expense", archived: true },
  ],
};
export function listPage(note: string, page = 1): TransactionPageResponse {
  return { items: [{ ...transaction, id: `tx-${note}`, note, sourceAccountId: null, sourceAccountName: null, destinationAccountId: accountId, destinationAccountName: "เงินสดเดิม", categoryId, categoryName: "เงินเดือนเดิม" }], total: "2", page, pageSize: 1, hasNextPage: page === 1 };
}
