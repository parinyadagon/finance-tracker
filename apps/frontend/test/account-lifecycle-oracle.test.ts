import { expect, it } from "vitest";
import type { TransactionDetailResponse } from "@/lib/api/generated/ledger";
import { financialTuple, verifyOracleControls } from "@/test/e2e/account-lifecycle-oracle";

it("rejects wrong money, swapped account assignments with the same total, and missing observations", () => {
  verifyOracleControls();
});

it("compares financial identity without reason/version and preserves submillisecond instants", () => {
  const original: TransactionDetailResponse = { id: "entry", type: "transfer", amountMinor: "100", sourceAccountId: "source", destinationAccountId: "destination", categoryId: null, sourceAccountName: "Source", destinationAccountName: "Destination", categoryName: null, note: "before", version: 1, occurredAt: "2026-10-01T00:00:00.123456Z", sourceAccountArchived: true, destinationAccountArchived: true, categoryArchived: false };
  const expected = { type: "transfer", amountMinor: "100", sourceAccountId: "source", destinationAccountId: "destination", categoryId: null, occurredAt: "1790812800123456" };
  expect(financialTuple(original)).toEqual(expected);
  expect(financialTuple({ ...original, note: "reason changed", version: 4 })).toEqual(expected);
  expect(financialTuple({ ...original, sourceAccountId: "destination", destinationAccountId: "source" })).not.toEqual(expected);
  expect(financialTuple({ ...original, occurredAt: "2026-10-01T00:00:00.123457Z" })).not.toEqual(expected);
});
