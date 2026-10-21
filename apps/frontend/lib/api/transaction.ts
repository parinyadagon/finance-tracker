import type { TransactionDetailResponse } from "@/lib/api/generated/ledger";
import validate from "@/lib/api/generated/validators/transaction-detail.mjs";

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function isTransactionID(value: unknown): value is string { return typeof value === "string" && uuid.test(value); }

export function isTransactionDetail(value: unknown): value is TransactionDetailResponse {
  return typeof value === "object" && value !== null && !Array.isArray(value) && validate(value)
    && (value.type !== "transfer" || typeof value.sourceAccountId === "string" && typeof value.destinationAccountId === "string" && value.sourceAccountId.toLowerCase() !== value.destinationAccountId.toLowerCase());
}

// Pick only contract fields; never retain extra private fields from an error body.
export function safeTransactionDetail(value: TransactionDetailResponse): TransactionDetailResponse {
  return { id: value.id, type: value.type, amountMinor: value.amountMinor, sourceAccountId: value.sourceAccountId,
    sourceAccountName: value.sourceAccountName, destinationAccountId: value.destinationAccountId,
    destinationAccountName: value.destinationAccountName, categoryId: value.categoryId, categoryName: value.categoryName,
    note: value.note, occurredAt: value.occurredAt, version: value.version, sourceAccountArchived: value.sourceAccountArchived,
    destinationAccountArchived: value.destinationAccountArchived, categoryArchived: value.categoryArchived };
}
