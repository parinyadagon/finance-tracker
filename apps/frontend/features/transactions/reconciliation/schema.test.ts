import { describe, expect, it } from "vitest";
import { reconciliationSchema, reasonSchema } from "./schema";
import { reconciliationSelection } from "./selection";
import { account } from "@/features/transactions/model/fixtures.test-support";

const schema = reconciliationSchema([account], () => new Date("2026-10-24T10:00:00Z"));
const draft = { accountId: account.id, actualBalance: "0", occurredAt: "2026-10-24T17:00:00", reason: " ตรวจนับ " };
describe("reconciliation draft validation", () => {
  it.each(["0", "-0.01", "92233720368547758.07", "-92233720368547758.08"])("accepts signed actual %s", (actualBalance) => expect(schema.safeParse({ ...draft, actualBalance }).success).toBe(true));
  it.each(["1.001", "92233720368547758.08", "-92233720368547758.09"])("rejects invalid actual %s", (actualBalance) => expect(schema.safeParse({ ...draft, actualBalance }).success).toBe(false));
  it("normalizes required reason by trim/NFC and counts Unicode codepoints", () => {
    expect(reasonSchema.parse(" e\u0301 ")).toBe("é");
    expect(reasonSchema.safeParse("😀".repeat(500)).success).toBe(true);
    expect(reasonSchema.safeParse("😀".repeat(501)).success).toBe(false);
    for (const value of ["", " ", "a\0b"]) expect(reasonSchema.safeParse(value).success).toBe(false);
  });
  it("rejects inactive/foreign accounts, tracking and future time", () => {
    for (const change of [{ accountId: "other" }, { occurredAt: "2026-09-23T23:59:59" }, { occurredAt: "2026-10-24T17:05:01" }]) expect(schema.safeParse({ ...draft, ...change }).success).toBe(false);
    expect(schema.parse(draft)).toMatchObject({ actualBalanceMinor: "0", reason: "ตรวจนับ" });
  });
  it("never silently selects another account from missing, malformed or duplicate query", () => {
    for (const value of [undefined, "bad", "22222222-2222-4222-8222-222222222222", [account.id, account.id]]) expect(reconciliationSelection(value, [account])).toEqual({ accountId: "", invalidSelection: true });
    expect(reconciliationSelection(account.id, [account])).toEqual({ accountId: account.id, invalidSelection: false });
  });
});
