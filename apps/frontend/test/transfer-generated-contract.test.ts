import { describe, expect, it } from "vitest";
import validateTransfer from "@/lib/api/generated/validators/transfer-response.mjs";
import validateDetail from "@/lib/api/generated/validators/transaction-detail.mjs";
import validateSummary from "@/lib/api/generated/validators/transaction-summary.mjs";

const transfer = {
  id: "30000000-0000-4000-8000-000000000001",
  type: "transfer",
  amountMinor: "10000",
  sourceAccountId: "10000000-0000-4000-8000-000000000001",
  sourceAccountName: "Cash",
  destinationAccountId: "10000000-0000-4000-8000-000000000002",
  destinationAccountName: "Bank",
  categoryId: null,
  categoryName: null,
  note: null,
  occurredAt: "2026-09-28T12:00:00.123456Z",
  version: 1,
  sourceAccountArchived: false,
  destinationAccountArchived: false,
  categoryArchived: false,
};

describe("Go-generated Transfer contracts", () => {
  it("checks Transfer create identity and bounded version", () => {
    expect(validateTransfer({ id: transfer.id, version: 1 })).toBe(true);
    for (const value of [{ id: "id", version: 1 }, { id: transfer.id, version: 0 }, { id: transfer.id, version: 1.5 }, { id: transfer.id, version: 2147483648 }]) {
      expect(validateTransfer(value)).toBe(false);
    }
  });

  it("requires both account roles and null category in Transfer details", () => {
    expect(validateDetail(transfer)).toBe(true);
    for (const change of [{ sourceAccountId: null }, { destinationAccountId: null }, { sourceAccountId: "bad" }, { categoryId: "20000000-0000-4000-8000-000000000001" }, { categoryId: "" }]) {
      expect(validateDetail({ ...transfer, ...change })).toBe(false);
    }
  });

  it("preserves summary compatibility and categorized timestamp acceptance", () => {
    expect(validateSummary({ ...transfer, id: "legacy-id", sourceAccountId: null, destinationAccountId: null, categoryId: "legacy-category", amountMinor: "-100" })).toBe(true);
    expect(validateDetail({ ...transfer, type: "income", sourceAccountId: null, categoryId: "20000000-0000-4000-8000-000000000001" })).toBe(true);
  });
});
