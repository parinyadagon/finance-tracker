import { describe, expect, it, vi } from "vitest";
import { APIError } from "@/lib/api/error";
import { isRecentTransactionList } from "./contract";
import { readRecentTransactions } from "./server";
import { transaction } from "@/features/transactions/model/fixtures.test-support";

describe("recent server reader", () => {
  it("requests the owner-scoped recent endpoint with the runtime validator", async () => {
    const archivedHistory = [{ ...transaction, destinationAccountName: "บัญชีเก็บถาวร", categoryName: "หมวดเก็บถาวร" }];
    const requestJSON = vi.fn().mockResolvedValue(archivedHistory);
    await expect(readRecentTransactions({ requestJSON })).resolves.toBe(archivedHistory);
    expect(requestJSON).toHaveBeenCalledWith("/api/transactions/recent", { validate: isRecentTransactionList });
    expect(isRecentTransactionList(archivedHistory)).toBe(true);
  });
  it("allows an empty history and enforces the existing twenty-record contract", () => {
    expect(isRecentTransactionList([])).toBe(true);
    expect(isRecentTransactionList(Array.from({ length: 20 }, () => transaction))).toBe(true);
    expect(isRecentTransactionList(Array.from({ length: 21 }, () => transaction))).toBe(false);
  });
  it("propagates read errors rather than replacing them with an empty history", async () => {
    const error = APIError.network();
    await expect(readRecentTransactions({ requestJSON: vi.fn().mockRejectedValue(error) })).rejects.toBe(error);
  });
});
