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
  return Array.isArray(value) && value.every(isTransactionSummary);
}

function isTransactionSummary(value: unknown): value is TransactionSummaryResponse {
  if (!record(value)) return false;
  if (!text(value.id) || typeof value.type !== "string" ||
    !["income", "expense", "transfer", "adjustment"].includes(value.type) || !version(value.version)) return false;
  if (typeof value.amountMinor !== "string" || !/^-?\d+$/.test(value.amountMinor)) return false;
  if (typeof value.occurredAt !== "string" ||
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(value.occurredAt) ||
    !Number.isFinite(Date.parse(value.occurredAt))) return false;
  return ["sourceAccountId", "sourceAccountName", "destinationAccountId", "destinationAccountName", "categoryId", "categoryName", "note"]
    .every((key) => value[key] === null || typeof value[key] === "string");
}

export function isTransactionPage(value: unknown): value is TransactionPageResponse {
  if (!record(value)) return false;
  if (!isTransactionSummaryList(value.items) || value.items.length > 100) return false;
  if (typeof value.total !== "string" || !/^\d{1,19}$/.test(value.total)) return false;
  if (!Number.isInteger(value.page) || Number(value.page) < 1 || Number(value.page) > 2147483647) return false;
  if (!Number.isInteger(value.pageSize) || Number(value.pageSize) < 1 || Number(value.pageSize) > 100) return false;
  if (typeof value.hasNextPage !== "boolean") return false;

  const page = Number(value.page);
  const pageSize = Number(value.pageSize);
  const total = BigInt(value.total);
  const offset = BigInt(page - 1) * BigInt(pageSize);
  const remaining = total > offset ? total - offset : BigInt(0);
  const expected = remaining > BigInt(pageSize) ? pageSize : Number(remaining);
  if (value.items.length !== expected) return false;
  if (value.hasNextPage !== (offset + BigInt(value.items.length) < total)) return false;
  return new Set(value.items.map((item) => item.id)).size === value.items.length;
}

type FilterOptionIdentity = { id: string };

export function isTransactionFilterOptions(value: unknown): value is TransactionFilterOptionsResponse {
  if (!record(value)) return false;
  return (["accounts", "categories"] as const).every((key) => {
    const group = value[key];
    if (!Array.isArray(group)) return false;
    if (!group.every((item) => {
      if (!record(item)) return false;
      if (!text(item.id) || !text(item.name) || typeof item.archived !== "boolean") return false;
      return typeof item.type === "string" &&
        (key === "accounts" ? ["cash", "bank", "e_wallet"] : ["income", "expense"]).includes(item.type);
    })) return false;
    return new Set(group.map((item: FilterOptionIdentity) => item.id)).size === group.length;
  });
}

export function isFormPreferences(value: unknown): value is TransactionFormPreferencesResponse {
  return record(value) && (value.lastAccountId === null || text(value.lastAccountId)) &&
    Array.isArray(value.categoryIds) && value.categoryIds.every(text) && new Set(value.categoryIds).size === value.categoryIds.length;
}
