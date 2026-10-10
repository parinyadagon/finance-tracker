import { describe, expect, it } from "vitest";
import { formatTransactionAmount, formatTransactionInstant, formatTransactionMoney } from "./presentation";

describe("transaction presentation", () => {
  it.each([
    ["0", "฿0.00"], ["1", "฿0.01"], ["-1", "−฿0.01"],
    ["99999999999999", "฿999,999,999,999.99"],
    ["9007199254740993", "฿90,071,992,547,409.93"],
    ["-9007199254740993", "−฿90,071,992,547,409.93"],
  ])("formats minor units %s exactly", (input, expected) => {
    expect(formatTransactionMoney(input)).toBe(expected);
  });
  it("uses Bangkok rather than the machine timezone and a Gregorian year", () => {
    expect(formatTransactionInstant("2026-12-31T17:00:00Z")).toBe("01/01/2027 00:00");
    expect(formatTransactionInstant("2027-01-01T00:00:00+07:00")).toBe("01/01/2027 00:00");
  });

  it("retains source precedence for an adjustment with both account IDs", () => {
    expect(formatTransactionAmount({
      type: "adjustment", amountMinor: "1000",
      sourceAccountId: "11111111-1111-4111-8111-111111111111",
      destinationAccountId: "22222222-2222-4222-8222-222222222222",
    })).toBe("−฿10.00");
  });
});
