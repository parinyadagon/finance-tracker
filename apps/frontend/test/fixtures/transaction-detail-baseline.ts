import type { TransactionDetailResponse } from "@/lib/api/generated/ledger";

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function isTransactionID(value: unknown): value is string { return typeof value === "string" && uuid.test(value); }

export function isTransactionDetail(value: unknown): value is TransactionDetailResponse {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const item = value as Record<string, unknown>;
  if (!isTransactionID(item.id) || typeof item.type !== "string" || !["income", "expense", "transfer", "adjustment"].includes(item.type) ||
    !Number.isInteger(item.version) || Number(item.version) < 1 || Number(item.version) > 2147483647 ||
    typeof item.amountMinor !== "string" || !/^\d{1,14}$/.test(item.amountMinor) || BigInt(item.amountMinor) < BigInt(1) || BigInt(item.amountMinor) > BigInt("99999999999999") ||
    typeof item.occurredAt !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(item.occurredAt) || !Number.isFinite(Date.parse(item.occurredAt)) ||
    !["sourceAccountArchived", "destinationAccountArchived", "categoryArchived"].every((key) => typeof item[key] === "boolean") ||
    !["sourceAccountId", "destinationAccountId", "categoryId"].every((key) => item[key] === null || isTransactionID(item[key])) ||
    !["sourceAccountName", "destinationAccountName", "categoryName", "note"].every((key) => item[key] === null || typeof item[key] === "string")) return false;
  if (item.type === "income" && (item.sourceAccountId !== null || item.destinationAccountId === null || item.categoryId === null)) return false;
  if (item.type === "expense" && (item.destinationAccountId !== null || item.sourceAccountId === null || item.categoryId === null)) return false;
  return true;
}

// Pick only contract fields; never retain extra private fields from an error body.
export function safeTransactionDetail(value: TransactionDetailResponse): TransactionDetailResponse {
  return { id: value.id, type: value.type, amountMinor: value.amountMinor, sourceAccountId: value.sourceAccountId,
    sourceAccountName: value.sourceAccountName, destinationAccountId: value.destinationAccountId,
    destinationAccountName: value.destinationAccountName, categoryId: value.categoryId, categoryName: value.categoryName,
    note: value.note, occurredAt: value.occurredAt, version: value.version, sourceAccountArchived: value.sourceAccountArchived,
    destinationAccountArchived: value.destinationAccountArchived, categoryArchived: value.categoryArchived };
}
