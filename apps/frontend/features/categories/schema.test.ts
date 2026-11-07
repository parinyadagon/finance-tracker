import { describe, expect, it } from "vitest";
import contract from "@/lib/api/generated/schemas/create-category-request.json";
import { categoryColors, categoryFormSchema, categoryIcons, normalizeCategoryName } from "./schema";
const values = { name: "หมวด", color: categoryColors[0], icon: categoryIcons[0] };
describe("Category name mirrors Go Unicode boundary", () => {
  it("uses generated write choices", () => { expect(categoryColors).toEqual(contract.properties.color.enum); expect(categoryIcons).toEqual(contract.properties.icon.enum); });
  it("trims all Go White_Space and normalizes NFC without trimming FEFF", () => {
    const whitespace = "\u0009\u000A\u000B\u000C\u000D\u0020\u0085\u00A0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200A\u2028\u2029\u202F\u205F\u3000";
    expect(categoryFormSchema.parse({ ...values, name: `${whitespace}e\u0301${whitespace}` }).name).toBe("é");
    expect(normalizeCategoryName("\uFEFF x \uFEFF")).toBe("\uFEFF x \uFEFF");
  });
  it.each(["", " \u0085 ", "x".repeat(51), "😀".repeat(51), "a\0b", "\uD800", "\uDC00"])("rejects invalid name %j", (name) => { expect(categoryFormSchema.safeParse({ ...values, name }).success).toBe(false); });
  it.each(["x".repeat(50), "😀".repeat(50), "e\u0301".repeat(50), "Straße", "STRASSE"])("counts NFC code points and leaves full case folding to API %j", (name) => { expect(categoryFormSchema.safeParse({ ...values, name }).success).toBe(true); });
  it("rejects unsupported appearance without replacing it", () => { expect(categoryFormSchema.safeParse({ ...values, color: "legacy", icon: "legacy" }).success).toBe(false); });
});
