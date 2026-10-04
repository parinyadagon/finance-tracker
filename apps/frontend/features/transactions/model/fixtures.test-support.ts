import type { AccountSummaryResponse, IncomeCategoryResponse, TransactionSummaryResponse } from "@/lib/api/generated/ledger";

export const account: AccountSummaryResponse = { id: "11111111-1111-4111-8111-111111111111", name: "เงินสด", type: "cash", openingBalanceMinor: "-10000", balanceMinor: "-10000", trackingStartDate: "2026-09-24", version: 1, hasBeenUsed: false };
export const category: IncomeCategoryResponse = { id: "22222222-2222-4222-8222-222222222222", name: "เงินเดือน", color: "#22c55e", icon: "wallet", version: 1 };
export const now = "2026-09-29T03:00:00.000Z";
export const payload = { destinationAccountId: account.id, categoryId: category.id, amountMinor: "125075", note: "เงินเดือน", occurredAt: "2026-09-29T03:00:00.000Z" };
export const transaction: TransactionSummaryResponse = { id: "33333333-3333-4333-8333-333333333333", type: "income", amountMinor: "125075", sourceAccountId: null, sourceAccountName: null, destinationAccountId: account.id, destinationAccountName: account.name, categoryId: category.id, categoryName: category.name, note: "เงินเดือน", occurredAt: payload.occurredAt, version: 1 };
