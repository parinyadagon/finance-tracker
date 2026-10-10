import type { IncomeResponse, IncomeCategoryResponse, TransactionSummaryResponse, TransactionFormPreferencesResponse, TransactionPageResponse, TransactionFilterOptionsResponse } from "@/lib/api/generated/ledger";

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
  return Array.isArray(value) && value.length <= 20 && isTransactionSummaryList(value);
}

function isTransactionSummaryList(value: unknown): value is TransactionSummaryResponse[] {
  return Array.isArray(value) && value.every((item) => record(item) &&
    text(item.id) && typeof item.type === "string" && ["income", "expense", "transfer", "adjustment"].includes(item.type) && version(item.version) &&
    typeof item.amountMinor === "string" && /^-?\d+$/.test(item.amountMinor) &&
    typeof item.occurredAt === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(item.occurredAt) && Number.isFinite(Date.parse(item.occurredAt)) &&
    ["sourceAccountId", "sourceAccountName", "destinationAccountId", "destinationAccountName", "categoryId", "categoryName", "note"].every((key) => item[key] === null || typeof item[key] === "string"));
}

export function isTransactionPage(value: unknown): value is TransactionPageResponse {
  if (!record(value) || !isTransactionSummaryList(value.items) || value.items.length > 100 ||
    typeof value.total !== "string" || !/^\d{1,19}$/.test(value.total) ||
    !Number.isInteger(value.page) || Number(value.page) < 1 || Number(value.page) > 2147483647 ||
    !Number.isInteger(value.pageSize) || Number(value.pageSize) < 1 || Number(value.pageSize) > 100 ||
    typeof value.hasNextPage !== "boolean") return false;
  const total = BigInt(value.total);
  const offset = BigInt(Number(value.page) - 1) * BigInt(Number(value.pageSize));
  const remaining = total > offset ? total - offset : BigInt(0);
  const expected = remaining > BigInt(Number(value.pageSize)) ? Number(value.pageSize) : Number(remaining);
  return value.items.length === expected && value.hasNextPage === (offset + BigInt(value.items.length) < total) &&
    new Set(value.items.map((item) => item.id)).size === value.items.length;
}

type FilterOptionIdentity = { id: string };

export function isTransactionFilterOptions(value: unknown): value is TransactionFilterOptionsResponse {
  if (!record(value)) return false;
  return (["accounts", "categories"] as const).every((key) => Array.isArray(value[key]) && value[key].every((item) =>
    record(item) && text(item.id) && text(item.name) && typeof item.archived === "boolean" &&
    typeof item.type === "string" && (key === "accounts" ? ["cash", "bank", "e_wallet"] : ["income", "expense"]).includes(item.type)) &&
    new Set(value[key].map((item: FilterOptionIdentity) => item.id)).size === value[key].length);
}

export function isFormPreferences(value: unknown): value is TransactionFormPreferencesResponse {
  return record(value) && (value.lastAccountId === null || text(value.lastAccountId)) &&
    Array.isArray(value.categoryIds) && value.categoryIds.every(text) && new Set(value.categoryIds).size === value.categoryIds.length;
}
