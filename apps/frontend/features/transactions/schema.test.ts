import { describe, expect, it } from "vitest";

import { incomeFormSchema, parseIncomeAmount, toBangkokInput } from "./schema";
import { account, category, now, payload } from "./fixtures.test-support";

describe("Income money input", () => {
  it("converts baht into exact decimal-string minor units", () => {
    expect(parseIncomeAmount("1,250.75")).toBe("125075");
    expect(parseIncomeAmount("999,999,999,999.99")).toBe("99999999999999");
  });
  it("rejects invalid and out-of-range amounts", () => {
    for (const amount of ["0", "-1", "+1", "1e3", "1.001", "1,25", "1000000000000", "", "NaN"]) {
      expect(parseIncomeAmount(amount), amount).toBeUndefined();
    }
  });
});

describe("Income form", () => {
  it("normalizes note and converts Bangkok wall time independently of browser timezone", () => {
    expect(toBangkokInput(new Date(now))).toBe("2026-09-29T10:00:00");
    const form = { destinationAccountId: account.id, categoryId: category.id, amount: "1,250.75", occurredAt: "2026-09-29T10:00:00", note: "  เงินเดือน  " };
    expect(incomeFormSchema([account], [category], () => new Date(now)).parse(form)).toEqual(payload);
  });
  it("rejects inactive references, invalid wall time, tracking/future boundaries and invalid notes", () => {
    const schema = incomeFormSchema([account], [category], () => new Date(now));
    const form = { destinationAccountId: account.id, categoryId: category.id, amount: "0.01", occurredAt: "2026-09-29T10:00:00", note: "" };
    for (const [field, value] of [
      ["destinationAccountId", "missing"], ["categoryId", "missing"],
      ["occurredAt", "2026-09-23T23:59:59"], ["occurredAt", "2026-09-29T10:05:01"],
      ["occurredAt", "2026-02-30T10:00"], ["occurredAt", "2026-09-29T24:00"], ["occurredAt", ""],
      ["note", "🙂".repeat(501)], ["note", "bad\0note"],
    ]) {
      const result = schema.safeParse({ ...form, [field]: value });
      expect(result.success, `${field}: ${value.slice(0, 30)}`).toBe(false);
      if (!result.success) expect(result.error.issues[0].path).toEqual([field]);
    }
    expect(schema.parse({ ...form, occurredAt: "2026-09-24T00:00" }).occurredAt).toBe("2026-09-23T17:00:00.000Z");
    expect(schema.parse({ ...form, occurredAt: "2026-09-29T10:05:00" })).not.toHaveProperty("note");
    expect(schema.parse({ ...form, note: " e\u0301 " }).note).toBe("é");
    expect(schema.parse({ ...form, note: "🙂".repeat(500) }).note).toHaveLength(1000);
  });
  it("uses Asia/Bangkok historical offset and compares the tracking boundary as a local date", () => {
    const schema = incomeFormSchema([{ ...account, trackingStartDate: "1900-01-01" }], [category], () => new Date(now));
    const form = { destinationAccountId: account.id, categoryId: category.id, amount: "0.01", occurredAt: "1900-01-01T00:00:00", note: "" };
    expect(schema.parse(form).occurredAt).toBe("1899-12-31T17:17:56.000Z");
    expect(schema.safeParse({ ...form, occurredAt: "1899-12-31T23:59:59" }).success).toBe(false);
  });
});
