import type { TransactionPageResponse, TransactionFilterOptionsResponse } from "@/lib/api/generated/ledger";
import { transaction } from "@/features/transactions/model/fixtures.test-support";

export const accountId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
export const categoryId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
export const listOptions: TransactionFilterOptionsResponse = {
  accounts: [{ id: accountId, name: "เงินสดเดิม", type: "cash", archived: true }],
  categories: [{ id: categoryId, name: "เงินเดือนเดิม", type: "income", archived: true }],
};
export function listPage(note: string, page = 1): TransactionPageResponse {
  return { items: [{ ...transaction, id: `tx-${note}`, note, sourceAccountId: null, sourceAccountName: null, destinationAccountId: accountId, destinationAccountName: "เงินสดเดิม", categoryId, categoryName: "เงินเดือนเดิม" }], total: "2", page, pageSize: 1, hasNextPage: page === 1 };
}
