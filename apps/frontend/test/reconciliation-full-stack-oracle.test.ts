import { describe, expect, it } from "vitest";
import { adjustmentFor, assertAccounts, assertCleanupScope, assertRows, balanceAt, balancesWithinRange, exactMoney, instant, isoInstant, planReconciliation, type AccountExpectation, type CleanupObservation, type ExpectedEntry, type FixtureManifest, type ObservedRow } from "@/test/e2e/reconciliation-full-stack-oracle";

const at = instant("2026-10-25T12:00:00.123456Z");
const account: AccountExpectation = { id: "cash", owner: "owner", opening: BigInt("10000"), trackingStart: instant("2026-10-25T00:00:00+07:00"), version: 1, firstUsed: "never" };
const income: ExpectedEntry = { id: "income", owner: "owner", kind: "income", amount: BigInt("100"), source: null, destination: "cash", category: "income-category", at, reason: "synthetic", version: 1, lifecycle: "active" };
const observed: ObservedRow = { id: "income", owner: "owner", kind: "income", amount: "100", source: null, destination: "cash", category: "income-category", at: isoInstant(at), reason: "synthetic", version: 1, deleted: false };

describe("FT17C independent exact ledger oracle", () => {
  it("rejects impossible calendar instants and 24:00 instead of normalizing observed rows", () => {
    for (const invalid of ["0000-01-01T00:00:00Z", "2026-02-30T00:00:00Z", "2026-02-29T00:00:00Z", "2026-04-31T00:00:00Z", "2026-10-25T24:00:00Z", "2026-10-25T12:00:00+24:00"]) expect(() => instant(invalid)).toThrow();
    expect(instant("2024-02-29T23:59:59.000001Z")).toBe(instant("2024-03-01T06:59:59.000001+07:00"));
    const valid: ExpectedEntry = { ...income, at: instant("2026-03-02T00:00:00Z") };
    expect(() => assertRows([valid], [{ ...observed, at: "2026-02-30T00:00:00Z" }])).toThrow();
    expect(() => assertAccounts([{ ...account, trackingStart: instant("2026-03-02T00:00:00+07:00") }], [{ id: "cash", owner: "owner", opening: "10000", trackingStart: "2026-02-30", version: 1, firstUsed: false }])).toThrow();
  });
  it("computes exact int64 money, UTC microseconds, offsets and same-instant grouping", () => {
    expect(exactMoney("9223372036854775807")).toBe((BigInt("1") << BigInt("63")) - BigInt("1"));
    expect(() => exactMoney("9223372036854775808")).toThrow();
    expect(() => exactMoney("1.00")).toThrow();
    expect(instant("2026-10-25T19:00:00.123456999+07:00")).toBe(at);
    expect(isoInstant(at)).toBe("2026-10-25T12:00:00.123456Z");
    expect(balanceAt(account, [income, { ...income, id: "future", at: at + BigInt("1") }, { ...income, id: "deleted", lifecycle: "deleted" }, { ...income, id: "foreign", owner: "other" }, { ...income, id: "pretracking", at: account.trackingStart - BigInt("1") }], at)).toBe(BigInt("10100"));
    const boundary = { ...account, opening: (BigInt("1") << BigInt("63")) - BigInt("1") };
    const minus: ExpectedEntry = { ...income, kind: "expense", id: "minus", category: "expense-category", source: "cash", destination: null };
    expect(balancesWithinRange(boundary, [income, minus])).toBe(true);
    expect(balancesWithinRange(boundary, [income, { ...minus, at: at + BigInt("1") }])).toBe(false);
    expect(balancesWithinRange({ ...account, opening: -(BigInt("1") << BigInt("63")) }, [minus])).toBe(false);
  });

  it("derives both signs/no-op before observation and keeps original receipt immutable", () => {
    const positive = planReconciliation(account, [income], BigInt("10200"), at);
    expect(positive.difference).toBe(BigInt("100"));
    expect(adjustmentFor(positive, "owner", "positive", "count").destination).toBe("cash");
    const negative = planReconciliation(account, [income], BigInt("9800"), at);
    const row = adjustmentFor(negative, "owner", "negative", "count");
    expect(row.source).toBe("cash");
    expect(balanceAt(account, [income, row], at)).toBe(BigInt("9800"));
    expect(negative.calculated).toBe(BigInt("10100"));
    const noop = planReconciliation(account, [], BigInt("10000"), at);
    expect(() => adjustmentFor(noop, "owner", "fake", "count")).toThrow();
    expect(balanceAt(account, [income], at)).not.toBe(noop.actual);
    expect(noop).toMatchObject({ calculated: BigInt("10000"), difference: BigInt("0"), adjustment: null });
  });

  it("refuses amount+1, identity, assignment, timestamp, version, category and marker corruption", () => {
    assertRows([income], [observed]);
    for (const change of [{ amount: "101" }, { id: "unknown" }, { owner: "other" }, { source: "cash", destination: null }, { at: isoInstant(at + BigInt("1")) }, { version: 2 }, { category: null }, { reason: "different" }, { deleted: true }]) {
      expect(() => assertRows([income], [{ ...observed, ...change }])).toThrow();
    }
    const second: ExpectedEntry = { ...income, id: "second", destination: "bank" };
    expect(() => assertRows([income, second], [{ ...observed, destination: "bank" }, { ...observed, id: "second", destination: "cash" }])).toThrow();
    expect(() => assertRows([income], [])).toThrow();
    expect(() => assertRows([], [observed])).toThrow();
    const row = { id: "cash", owner: "owner", opening: "10000", trackingStart: "2026-10-25", version: 1, firstUsed: false };
    assertAccounts([account], [row]);
    expect(() => assertAccounts([account], [{ ...row, firstUsed: true }])).toThrow();
    expect(() => assertAccounts([account], [{ ...row, version: 2 }])).toThrow();
  });
});

describe("FT17C exact fixture cleanup manifest", () => {
  const manifest: FixtureManifest = { owner: { id: "owner", username: "par235_synthetic", email: "par235_synthetic@example.com" }, accounts: ["cash"], categories: ["category"], entries: ["income"], claims: [{ owner: "owner", operation: "reconcile_account", key: "private-noop", resource: null, finalized: true }, { owner: "owner", operation: "reconcile_account", key: "private-purged", resource: "purged", finalized: true }] };
  const observation: CleanupObservation = { ...manifest };
  it("guards full owner tuple/resource/key sets including SQL NULL and purged resource claims", () => {
    expect(assertCleanupScope(manifest, observation)).toBe("delete");
    expect(() => assertCleanupScope(manifest, { ...observation, owner: { ...manifest.owner, email: "other@example.com" } })).toThrow();
    for (const resource of ["accounts", "categories", "entries"] as const) {
      expect(() => assertCleanupScope(manifest, { ...observation, [resource]: [...observation[resource], "unregistered"] })).toThrow();
    }
    expect(() => assertCleanupScope(manifest, { ...observation, claims: observation.claims.slice(1) })).toThrow();
    expect(() => assertCleanupScope(manifest, { ...observation, claims: [...observation.claims, { ...manifest.claims[0], key: "unregistered" }] })).toThrow();
    expect(() => assertCleanupScope(manifest, { ...observation, claims: observation.claims.map((claim) => ({ ...claim, resource: "wrong-null" })) })).toThrow();
  });
  it("accepts cleanup twice only after all registered children/claims are absent and refuses orphans", () => {
    const empty: CleanupObservation = { owner: null, accounts: [], categories: [], entries: [], claims: [] };
    expect(assertCleanupScope(manifest, empty)).toBe("absent");
    expect(assertCleanupScope(manifest, empty)).toBe("absent");
    expect(() => assertCleanupScope(manifest, { ...empty, entries: ["income"] })).toThrow();
    expect(() => assertCleanupScope(manifest, { ...empty, claims: manifest.claims })).toThrow();
  });
});
