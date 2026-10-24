import { describe, expect, it } from "vitest";
import { isReconciliationResult, reconcileAccount, sameAdjustmentIdentity, updateAdjustmentReason } from "./api";
import { account, transaction } from "@/features/transactions/model/fixtures.test-support";
import type { requestBrowserJSON } from "@/lib/api/browser";

const command = { actualBalanceMinor: "-23", occurredAt: "2026-10-24T10:00:00Z", reason: "ตรวจยอด" };
const created = { status: "created", accountId: account.id, occurredAt: command.occurredAt, calculatedBalanceMinor: "10", actualBalanceMinor: "-23", differenceMinor: "-33", adjustment: { id: transaction.id, version: 1 } };
function transport(value: unknown) {
  const requestJSON: typeof requestBrowserJSON = async (_path, options) => {
    if (!options.validate(value)) throw new Error("invalid response");
    return value;
  };
  return { requestJSON };
}
describe("generated reconciliation response boundary", () => {
  it("accepts exact created/no-op variants and rejects malformed relationships", () => {
    expect(isReconciliationResult(created)).toBe(true);
    expect(isReconciliationResult({ ...created, status: "no-op", calculatedBalanceMinor: "-23", differenceMinor: "0", adjustment: null })).toBe(true);
    for (const change of [{ differenceMinor: "33" }, { adjustment: null }, { status: "other" }, { actualBalanceMinor: "9223372036854775808" }, { adjustment: { id: transaction.id, version: 2 } }]) {
      expect(isReconciliationResult({ ...created, ...change })).toBe(false);
    }
  });
  it("rejects valid-shaped receipts for another account, actual balance or instant", async () => {
    await expect(reconcileAccount(account.id, command, "key", transport(created))).resolves.toEqual(created);
    for (const change of [{ accountId: transaction.id }, { occurredAt: "2026-10-24T10:00:01Z" }, { actualBalanceMinor: "-24", differenceMinor: "-34" }]) {
      await expect(reconcileAccount(account.id, command, "key", transport({ ...created, ...change }))).rejects.toThrow();
    }
  });
  it("accepts only the immutable Adjustment identity, next version and submitted reason", async () => {
    const base = { ...transaction, type: "adjustment", categoryId: null, categoryName: null, note: "เดิม", sourceAccountArchived: false, destinationAccountArchived: false, categoryArchived: false };
    const latest = { ...base, version: base.version + 1, note: "ใหม่" };
    await expect(updateAdjustmentReason(base, { reason: "ใหม่", version: base.version }, undefined, transport(latest))).resolves.toEqual(latest);
    await expect(updateAdjustmentReason(base, { reason: "ใหม่", version: base.version }, undefined, transport({ ...latest, amountMinor: "9" }))).rejects.toThrow();
  });
  it("compares normalized microseconds instead of accepting a different instant within the same millisecond", async () => {
    const submitted = { ...command, occurredAt: "2026-10-24T17:00:00.123456999+07:00" };
    const result = { ...created, occurredAt: "2026-10-24T10:00:00.123456Z" };
    await expect(reconcileAccount(account.id, submitted, "key", transport(result))).resolves.toEqual(result);
    await expect(reconcileAccount(account.id, submitted, "key", transport({ ...result, occurredAt: "2026-10-24T10:00:00.123457Z" }))).rejects.toThrow();
    await expect(reconcileAccount(account.id, { ...command, occurredAt: "2026-10-24T10:00:00.120000Z" }, "key", transport({ ...created, occurredAt: "2026-10-24T10:00:00.12Z" }))).resolves.toBeDefined();
  });
  it("rejects shifted Adjustment identity and PATCH success at microsecond precision while accepting equivalent fractions", async () => {
    const base = { ...transaction, type: "adjustment", categoryId: null, categoryName: null, note: "เดิม", occurredAt: "2026-10-24T10:00:00.123456Z", sourceAccountArchived: false, destinationAccountArchived: false, categoryArchived: false };
    const latest = { ...base, version: base.version + 1, note: "ใหม่", occurredAt: "2026-10-24T10:00:00.123457Z" };
    expect(sameAdjustmentIdentity(base, latest)).toBe(false);
    await expect(updateAdjustmentReason(base, { reason: "ใหม่", version: base.version }, undefined, transport(latest))).rejects.toThrow();
    const equivalentBase = { ...base, occurredAt: "2026-10-24T10:00:00.123400Z" };
    const equivalentLatest = { ...latest, occurredAt: "2026-10-24T10:00:00.1234Z" };
    expect(sameAdjustmentIdentity(equivalentBase, equivalentLatest)).toBe(true);
    await expect(updateAdjustmentReason(equivalentBase, { reason: "ใหม่", version: base.version }, undefined, transport(equivalentLatest))).resolves.toEqual(equivalentLatest);
  });
});
