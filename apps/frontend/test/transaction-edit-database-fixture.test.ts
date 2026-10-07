import { expect, it, vi } from "vitest";
import { FT13FixtureScope, openFT13Database } from "@/test/e2e/transaction-edit-database-fixture";

it("opens only the explicitly selected local Preview database through the existing identity checks", () => {
  const run = vi.fn().mockReturnValueOnce("abcdef123456")
    .mockReturnValueOnce(JSON.stringify({ "com.docker.compose.project": "finance-tracker-backend", "com.docker.compose.service": "postgres-preview" }))
    .mockReturnValueOnce("finance_preview").mockReturnValueOnce("8");
  const db = openFT13Database("https://preview.finance-tracker.localhost", { FT13_E2E_DATABASE_FIXTURES: "1", FT13_E2E_COMPOSE_PROJECT: "finance-tracker-backend" }, run);
  expect(db.query).toBeTypeOf("function");
  expect(run).toHaveBeenCalledTimes(4);
  expect(run.mock.calls[0][0]).toContain("label=com.docker.compose.project=finance-tracker-backend");
});

it.each([
  ["https://preview.finance-tracker.localhost", {}],
  ["https://finance.example.com", { FT13_E2E_DATABASE_FIXTURES: "1", FT13_E2E_COMPOSE_PROJECT: "finance-tracker-backend" }],
  ["https://preview.finance-tracker.localhost", { FT13_E2E_DATABASE_FIXTURES: "1", COMPOSE_PROJECT_NAME: "finance-tracker-backend" }],
  ["https://preview.finance-tracker.localhost", { FT13_E2E_DATABASE_FIXTURES: "1", FT13_E2E_COMPOSE_PROJECT: "production" }],
])("refuses an unapproved fixture target before executing Docker (%s)", (origin, env) => {
  const run = vi.fn();
  expect(() => openFT13Database(origin, env, run)).toThrow();
  expect(run).not.toHaveBeenCalled();
});

const owners: [string, string] = ["11111111-1111-4111-8111-111111111111", "22222222-2222-4222-8222-222222222222"];
const accounts = Array.from({ length: 5 }, (_, index) => `aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa${index}`) as [string, string, string, string, string];
const marker = "FT13C-33333333-3333-4333-8333-333333333333";
function database(query = vi.fn().mockReturnValue("5")) {
  return { query, snapshot: vi.fn(), cleanupAwareSnapshot: vi.fn(), resolveOwner: vi.fn(), cleanupAccounts: vi.fn() };
}
it("rejects mismatched ownership before seed/archive/cleanup writes", () => {
  const db = database(vi.fn().mockReturnValue("4"));
  expect(() => new FT13FixtureScope(db, owners, accounts, marker)).toThrow("ownership mismatch");
  expect(db.query).toHaveBeenCalledTimes(1);
  expect(db.query.mock.calls[0][0]).toMatch(/^SELECT/);
});
it("bounds cleanup by both owners and newly created accounts, including children with lost responses", () => {
  const db = database();
  const scope = new FT13FixtureScope(db, owners, accounts, marker);
  expect(() => scope.archivedBalance(owners[0])).toThrow("non-fixture");
  expect(db.query).toHaveBeenCalledTimes(1);
  db.query.mockReturnValueOnce("").mockReturnValueOnce("0");
  scope.cleanup();
  const statement = db.query.mock.calls[1][0] as string;
  expect(statement).toMatch(/^BEGIN; DELETE FROM idempotency_records/);
  expect(statement.indexOf("DELETE FROM idempotency_records")).toBeLessThan(statement.indexOf("DELETE FROM transactions"));
  expect(statement).toContain(`user_id IN ('${owners[0]}','${owners[1]}')`);
  for (const account of accounts) expect(statement).toContain(`'${account}'`);
  expect(statement).toContain("source_account_id IN");
  expect(statement).toContain("destination_account_id IN");
  expect(statement).toMatch(/COMMIT;$/);
});
