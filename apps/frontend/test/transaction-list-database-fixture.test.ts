import { describe, expect, it, vi } from "vitest";
import { fixtureProject, openFT12Database, FT12FixtureScope } from "@/test/e2e/transaction-list-database-fixture";

const origin = "https://preview.finance-tracker.localhost";
const env = { FT12_E2E_DATABASE_FIXTURES: "1", FT12_E2E_COMPOSE_PROJECT: "finance-tracker-backend" };
describe("FT-12 database fixture boundaries", () => {
  it("requires opt-in, exact Preview origin and an explicit allowed Compose project", () => {
    expect(fixtureProject(origin, env)).toBe("finance-tracker-backend");
    expect(fixtureProject(origin, { FT12_E2E_DATABASE_FIXTURES: "1", COMPOSE_PROJECT_NAME: "finance-tracker-ci-12-3" })).toBe("finance-tracker-ci-12-3");
    for (const values of [{}, { ...env, FT12_E2E_DATABASE_FIXTURES: "0" }, { ...env, FT12_E2E_COMPOSE_PROJECT: "production" }]) {
      expect(() => fixtureProject(origin, values)).toThrow();
    }
    for (const target of ["https://finance.example.com", "http://preview.finance-tracker.localhost", "https://dev.finance-tracker.localhost"]) expect(() => fixtureProject(target, env)).toThrow();
  });
  it("refuses ambiguous containers and mismatched labels/database before permitting fixture writes", () => {
    const multiple = vi.fn().mockReturnValue("abcdef123456\nabcdef234567");
    expect(() => openFT12Database(origin, env, multiple)).toThrow(/exactly one/);
    expect(multiple).toHaveBeenCalledOnce();
    const labels = vi.fn().mockReturnValueOnce("abcdef123456").mockReturnValueOnce(JSON.stringify({ "com.docker.compose.project": "production", "com.docker.compose.service": "postgres-preview" }));
    expect(() => openFT12Database(origin, env, labels)).toThrow(/identity/);
    expect(labels.mock.calls).toHaveLength(2);
    const database = vi.fn().mockReturnValueOnce("abcdef123456").mockReturnValueOnce(JSON.stringify({ "com.docker.compose.project": "finance-tracker-backend", "com.docker.compose.service": "postgres-preview" })).mockReturnValueOnce("finance_dev");
    expect(() => openFT12Database(origin, env, database)).toThrow(/database/);
    expect(database.mock.calls).toHaveLength(3);
  });
  it("rejects foreign account ownership and mutations outside the fixture manifest", () => {
    const db = { query: vi.fn().mockReturnValue("2"), resolveOwner: vi.fn(), snapshot: vi.fn(), cleanupAwareSnapshot: vi.fn(), cleanupAccounts: vi.fn() };
    const owners: [string, string] = ["aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb"];
    const accounts: [string, string, string] = ["cccccccc-cccc-4ccc-8ccc-cccccccccccc", "dddddddd-dddd-4ddd-8ddd-dddddddddddd", "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee"];
    const marker = "FT12C-11111111-1111-4111-8111-111111111111";
    expect(() => new FT12FixtureScope(db, owners, accounts, marker)).toThrow(/ownership/);
    db.query.mockReturnValue("3");
    const scope = new FT12FixtureScope(db, owners, accounts, marker);
    db.query.mockClear();
    expect(() => scope.softDelete("ffffffff-ffff-4fff-8fff-ffffffffffff")).toThrow(/non-fixture/);
    expect(db.query).not.toHaveBeenCalled();
  });
});

it("retains verified manifest IDs for intent cleanup after the transaction is purged", () => {
  const db = { query: vi.fn().mockReturnValue("3"), resolveOwner: vi.fn(), snapshot: vi.fn(), cleanupAwareSnapshot: vi.fn(), cleanupAccounts: vi.fn() };
  const owners: [string, string] = ["aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb"];
  const accounts: [string, string, string] = ["cccccccc-cccc-4ccc-8ccc-cccccccccccc", "dddddddd-dddd-4ddd-8ddd-dddddddddddd", "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee"];
  const marker = "FT12C-11111111-1111-4111-8111-111111111111";
  const scope = new FT12FixtureScope(db, owners, accounts, marker);
  const row = { id: "ffffffff-ffff-4fff-8fff-ffffffffffff", type: "income", amountMinor: "1", occurredAt: "2026-10-07T12:00:00Z", note: marker };
  db.query.mockReturnValue("0"); expect(() => scope.remember(row)).toThrow(/ownership/);
  expect(scope.rows).toHaveLength(0);
  db.query.mockReturnValue("1"); scope.remember(row);
  expect(db.query.mock.lastCall?.[0]).toContain(`left(note,${marker.length})='${marker}'`);
  db.query.mockClear(); db.query.mockReturnValue("0"); scope.cleanup();
  const cleanup = db.query.mock.calls[0][0] as string;
  expect(cleanup).toContain(`UNION SELECT unnest(ARRAY['${row.id}']::uuid[])`);
  expect(cleanup).toContain(`DELETE FROM idempotency_records WHERE user_id IN ('${owners[0]}','${owners[1]}')`);
  expect(cleanup).toContain(`source_account_id IN ('${accounts.join("','")}')`);
  expect(cleanup).not.toMatch(/DELETE FROM (users|sessions)|TRUNCATE/i);
});
