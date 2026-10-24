import { describe, expect, it } from "vitest";
import { parseSignedBalance } from "./signed-balance";

describe("signed int64 actual/opening balance", () => {
  it.each([["0", "0"], ["-0.00", "0"], ["-1,234.56", "-123456"], ["92233720368547758.07", "9223372036854775807"], ["-92233720368547758.08", "-9223372036854775808"]])("parses %s exactly", (input, expected) => expect(parseSignedBalance(input)).toBe(expected));
  it.each(["92233720368547758.08", "-92233720368547758.09", "1.001", "1e3", "1,23", "+1", "", "NaN"])("rejects %s", (input) => expect(parseSignedBalance(input)).toBeUndefined());
});
