import { expect, it } from "vitest";
import type {
  TransactionConflictResponse,
  TransactionDetailResponse,
  TransactionSummaryResponse,
} from "@/lib/api/generated/ledger";

it("uses the flattened HTTP detail shape for success and conflict", () => {
  const detail: TransactionDetailResponse = {
    id: "30000000-0000-0000-0000-000000000001",
    type: "expense",
    amountMinor: "99999999999999",
    sourceAccountId: "10000000-0000-0000-0000-000000000001",
    sourceAccountName: "Cash",
    destinationAccountId: null,
    destinationAccountName: null,
    categoryId: "20000000-0000-0000-0000-000000000001",
    categoryName: "Food",
    note: null,
    occurredAt: "2026-09-28T12:00:00Z",
    version: 2,
    sourceAccountArchived: true,
    destinationAccountArchived: false,
    categoryArchived: false,
  };
  const summary: TransactionSummaryResponse = detail;
  const conflict: TransactionConflictResponse = {
    code: "RESOURCE_CONFLICT",
    message: "Conflict",
    fieldErrors: {},
    requestId: "request-id",
    currentVersion: detail.version,
    currentTransaction: detail,
  };
  expect(summary.id).toBe(conflict.currentTransaction.id);
  expect(conflict.currentTransaction.amountMinor).toBe("99999999999999");
  expect(JSON.parse(JSON.stringify(conflict)).currentTransaction).toEqual(detail);
});
