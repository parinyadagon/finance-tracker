import type { IncomeResponse, IncomeCategoryResponse, TransactionSummaryResponse, TransactionFormPreferencesResponse } from "@/lib/api/generated/ledger";

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function text(value: unknown): value is string { return typeof value === "string" && value.length > 0; }
function version(value: unknown) { return Number.isSafeInteger(value) && Number(value) > 0; }

export function isIncomeResponse(value: unknown): value is IncomeResponse {
  return record(value) && text(value.id) && version(value.version);
}

export function isIncomeCategoryList(value: unknown): value is IncomeCategoryResponse[] {
  return Array.isArray(value) && value.every((item) => record(item) && text(item.id) && text(item.name) && text(item.color) && text(item.icon) && version(item.version));
}

export function isRecentTransactionList(value: unknown): value is TransactionSummaryResponse[] {
  return Array.isArray(value) && value.length <= 20 && value.every((item) => record(item) &&
    text(item.id) && ["income", "expense", "transfer", "adjustment"].includes(String(item.type)) && version(item.version) &&
    typeof item.amountMinor === "string" && /^-?\d+$/.test(item.amountMinor) &&
    typeof item.occurredAt === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(item.occurredAt) && Number.isFinite(Date.parse(item.occurredAt)) &&
    ["sourceAccountId", "sourceAccountName", "destinationAccountId", "destinationAccountName", "categoryId", "categoryName", "note"].every((key) => item[key] === null || typeof item[key] === "string"));
}

export function isFormPreferences(value: unknown): value is TransactionFormPreferencesResponse {
  return record(value) && (value.lastAccountId === null || text(value.lastAccountId)) &&
    Array.isArray(value.categoryIds) && value.categoryIds.every(text) && new Set(value.categoryIds).size === value.categoryIds.length;
}
