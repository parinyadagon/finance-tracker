import type { TransactionDetailResponse } from "@/lib/api/generated/ledger";
import validate from "@/lib/api/generated/validators/transaction-detail.mjs";

export function isTransactionDetailPilot(value: unknown): value is TransactionDetailResponse {
  return typeof value === "object" && value !== null && !Array.isArray(value) && validate(value);
}
