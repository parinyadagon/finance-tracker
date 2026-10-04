import { describe, expect, it } from "vitest";
import { parseTransactionAmount } from "./transaction-form-values";

describe("Transaction money input", () => {
  it("converts baht into exact decimal-string minor units", () => {
    expect(parseTransactionAmount("1,250.75")).toBe("125075");
    expect(parseTransactionAmount("999,999,999,999.99")).toBe("99999999999999");
  });
  it("rejects invalid and out-of-range amounts", () => {
    for (const amount of ["0", "-1", "+1", "1e3", "1.001", "1,25", "1000000000000", "", "NaN"]) {
      expect(parseTransactionAmount(amount), amount).toBeUndefined();
    }
  });
});
