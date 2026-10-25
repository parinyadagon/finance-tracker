import { describe, expect, it } from "vitest";
import { adjustmentFor, assertAccounts, assertCleanupScope, assertRows, assertWorkerPurgeScope, balanceAt, balancesWithinRange, exactMoney, instant, isoInstant, planReconciliation, type AccountExpectation, type CleanupObservation, type ExpectedEntry, type FixtureManifest, type FixtureObservation, type ObservedRow, type PurgeRegistration } from "@/test/e2e/reconciliation-full-stack-oracle";

const at = instant("2026-10-25T12:00:00.123456Z");
const account: AccountExpectation = { id: "cash", owner: "owner", opening: BigInt("10000"), trackingStart: instant("2026-10-25T00:00:00+07:00"), version: 1, firstUsed: "never" };
const income: ExpectedEntry = { id: "income", owner: "owner", kind: "income", amount: BigInt("100"), source: null, destination: "cash", category: "income-category", at, reason: "synthetic", version: 1, lifecycle: "active" };
const observed: ObservedRow = { id: "income", owner: "owner", kind: "income", amount: "100", source: null, destination: "cash", category: "income-category", at: isoInstant(at), reason: "synthetic", version: 1, deleted: false, undoExpiresAt: null };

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

describe("FT17C preregistered worker purge", () => {
  const deleted: ExpectedEntry = { ...income, lifecycle: "deleted", version: 2 };
  const row: ObservedRow = { ...observed, deleted: true, version: 2, undoExpiresAt: isoInstant(at) };
  const registration: PurgeRegistration = { id: income.id, owner: income.owner, version: 2, expiresAt: at };
  const manifest: FixtureManifest = { owner: { id: "owner", username: "par235_synthetic", email: "par235_synthetic@example.com" }, accounts: ["cash"], categories: ["category"], entries: [income.id], claims: [{ owner: "owner", operation: "reconcile_account", key: "retained", resource: income.id, finalized: true }] };
  const snapshot: FixtureObservation = { ...manifest, rows: [row], observedAt: isoInstant(at + BigInt("1")), accountOwners: [{ id: "cash", owner: "owner" }], categoryOwners: [{ id: "category", owner: "owner" }] };
  const purged: FixtureObservation = { ...snapshot, entries: [], rows: [] };

  it("accepts only the preregistered expired disappearance rejected by the former exact set check", () => {
    expect(() => assertCleanupScope(manifest, purged)).toThrow("cleanup resource manifest mismatch");
    expect(assertWorkerPurgeScope(manifest, [deleted], [registration], purged)).toEqual({ action: "delete", eligible: [income.id] });
    expect(manifest.entries).toEqual([income.id]);
    expect(deleted.lifecycle).toBe("deleted");
    expect(purged.claims).toEqual(manifest.claims);
  });

  it("checks every field of expired rows still present before the worker runs", () => {
    expect(assertWorkerPurgeScope(manifest, [deleted], [registration], snapshot).action).toBe("delete");
    for (const change of [{ amount: "101" }, { owner: "foreign" }, { version: 3 }, { deleted: false }, { destination: "bank" }, { at: isoInstant(at + BigInt("1")) }, { category: null }, { reason: "changed" }]) {
      expect(() => assertWorkerPurgeScope(manifest, [deleted], [registration], { ...snapshot, rows: [{ ...row, ...change }] })).toThrow("row content mismatch");
    }
  });

  it("refuses missing active, unregistered, unexpired and exact-expiry rows", () => {
    expect(() => assertWorkerPurgeScope(manifest, [income], [], purged)).toThrow("cleanup resource manifest mismatch");
    expect(() => assertWorkerPurgeScope(manifest, [deleted], [], purged)).toThrow("cleanup resource manifest mismatch");
    for (const observedAt of [isoInstant(at - BigInt("1")), isoInstant(at)]) {
      expect(() => assertWorkerPurgeScope(manifest, [deleted], [registration], { ...purged, observedAt })).toThrow("cleanup resource manifest mismatch");
    }
  });

  it("refuses registration owner, identity, version, lifecycle and duplicate corruption", () => {
    for (const change of [{ id: "unregistered" }, { owner: "foreign" }, { version: 1 }]) {
      expect(() => assertWorkerPurgeScope(manifest, [deleted], [{ ...registration, ...change }], purged)).toThrow("purge registration tuple mismatch");
    }
    expect(() => assertWorkerPurgeScope(manifest, [income], [registration], purged)).toThrow("purge registration tuple mismatch");
    expect(() => assertWorkerPurgeScope(manifest, [deleted], [registration, registration], snapshot)).toThrow("purge registration tuple mismatch");
    expect(() => assertWorkerPurgeScope(manifest, [deleted], [{ ...registration, expiresAt: at - BigInt("1") }], snapshot)).toThrow("purge registration expiry mismatch");
  });

  it("keeps all owner, account, category and claim guards exact after purge", () => {
    expect(() => assertWorkerPurgeScope(manifest, [deleted], [registration], { ...purged, owner: { ...manifest.owner, email: "foreign@example.com" } })).toThrow("cleanup identity tuple mismatch");
    for (const resource of ["accounts", "categories", "entries"] as const) {
      const corrupt = { ...purged, [resource]: [...purged[resource], "extra"], accountOwners: resource === "accounts" ? [...purged.accountOwners, { id: "extra", owner: "owner" }] : purged.accountOwners, categoryOwners: resource === "categories" ? [...purged.categoryOwners, { id: "extra", owner: "owner" }] : purged.categoryOwners };
      expect(() => assertWorkerPurgeScope(manifest, [deleted], [registration], corrupt)).toThrow("cleanup resource manifest mismatch");
    }
    for (const claims of [[], [...manifest.claims, { ...manifest.claims[0], key: "extra" }], [{ ...manifest.claims[0], owner: "foreign" }], [{ ...manifest.claims[0], operation: "create_income" }], [{ ...manifest.claims[0], resource: null }], [{ ...manifest.claims[0], finalized: false }]]) {
      expect(() => assertWorkerPurgeScope(manifest, [deleted], [registration], { ...purged, claims })).toThrow("cleanup claim manifest mismatch");
    }
    expect(() => assertWorkerPurgeScope(manifest, [deleted], [registration], { ...purged, rows: [row] })).toThrow("row identity set mismatch");
    expect(() => assertWorkerPurgeScope({ ...manifest, entries: [] }, [{ ...deleted, lifecycle: "purged" }], [registration], { ...snapshot, rows: [{ ...row, owner: "foreign" }] })).toThrow("cleanup resource manifest mismatch");
  });

  it("refuses account and category ownership changes without changing the expected manifest", () => {
    const before = structuredClone(manifest);
    for (const resource of ["accountOwners", "categoryOwners"] as const) {
      expect(() => assertWorkerPurgeScope(manifest, [deleted], [registration], { ...snapshot, [resource]: snapshot[resource].map((item) => ({ ...item, owner: "foreign" })) })).toThrow("cleanup resource owner mismatch");
      expect(manifest).toEqual(before);
    }
  });

  it("refuses missing duplicate extra and orphan resource-owner bindings", () => {
    for (const resource of ["accountOwners", "categoryOwners"] as const) {
      for (const bindings of [[], [...snapshot[resource], ...snapshot[resource]], [...snapshot[resource], { id: "extra", owner: "owner" }]]) {
        expect(() => assertWorkerPurgeScope(manifest, [deleted], [registration], { ...snapshot, [resource]: bindings })).toThrow("cleanup resource owner binding mismatch");
      }
    }
    expect(() => assertWorkerPurgeScope(manifest, [deleted], [registration], { ...purged, owner: null, accounts: [], categories: [], claims: [] })).toThrow("cleanup resource owner binding mismatch");
  });

  it("accepts empty cleanup twice and rejects orphan rows with an absent owner", () => {
    const empty: FixtureObservation = { ...purged, owner: null, accounts: [], categories: [], claims: [], accountOwners: [], categoryOwners: [] };
    expect(assertWorkerPurgeScope(manifest, [deleted], [registration], empty).action).toBe("absent");
    expect(assertWorkerPurgeScope(manifest, [deleted], [registration], empty).action).toBe("absent");
    expect(() => assertWorkerPurgeScope(manifest, [deleted], [registration], { ...empty, rows: [row] })).toThrow("row identity set mismatch");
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
