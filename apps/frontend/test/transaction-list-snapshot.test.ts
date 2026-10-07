import { expect, it } from "vitest";
import { assertCleanupOnlyChanges, type CleanupAwareSnapshot } from "@/test/e2e/transaction-list-snapshot";

const time = "2026-10-07T12:00:10Z";
function snapshot(): CleanupAwareSnapshot {
  return { observedAt: time, ledger: {
    transactions: [
      { id: "active", amount_minor: 100, deleted_at: null, undo_expires_at: null },
      { id: "expired", amount_minor: 200, deleted_at: "2026-10-07T12:00:00Z", undo_expires_at: time },
    ], accounts: [{ id: "account", first_used_at: time, opening_balance_minor: 0 }],
    categories: [{ id: "category", first_used_at: time }], intents: [{ resource_id: "expired" }],
  } };
}
it("allows only expired soft-deleted rows to disappear and ignores elapsed database time", () => {
  const before = snapshot(), after = snapshot(); after.observedAt = "2026-10-07T12:01:00Z";
  assertCleanupOnlyChanges(before, after);
  after.ledger.transactions = after.ledger.transactions.filter(row => row.id !== "expired");
  assertCleanupOnlyChanges(before, after);
});
it("detects a one-minor-unit change beyond JavaScript safe integer precision", () => {
  const before = snapshot(), after = snapshot();
  before.ledger.transactions[0].row = '{"amount_minor":9007199254740992}';
  after.ledger.transactions[0].row = '{"amount_minor":9007199254740993}';
  expect(() => assertCleanupOnlyChanges(before, after)).toThrow("transaction change");
});
it("rejects purge even one microsecond before database expiry", () => {
  const before = snapshot(), after = snapshot();
  before.ledger.transactions[1].undo_expires_at = "2026-10-07T12:00:10.000001+00:00";
  after.observedAt = "2026-10-07T12:00:10.000000+00:00";
  after.ledger.transactions.pop();
  expect(() => assertCleanupOnlyChanges(before, after)).toThrow("missing transaction");
  after.observedAt = "2026-10-07T12:00:10.000001+00:00";
  assertCleanupOnlyChanges(before, after);
});
it.each(["active missing", "early purge", "new row", "amount", "deleted metadata", "account usage", "category usage", "intent", "invalid time"])("rejects %s even while cleanup is enabled", scenario => {
  const before = snapshot(), after = snapshot();
  switch (scenario) {
    case "active missing": after.ledger.transactions.shift(); break;
    case "early purge": after.observedAt = "2026-10-07T12:00:09.999Z"; after.ledger.transactions.pop(); break;
    case "new row": after.ledger.transactions.push({ id: "new" }); break;
    case "amount": after.ledger.transactions[0].amount_minor = 101; break;
    case "deleted metadata": after.ledger.transactions[1].undo_expires_at = "2026-10-07T12:00:11Z"; break;
    case "account usage": after.ledger.accounts = [{ id: "account", first_used_at: null, opening_balance_minor: 0 }]; break;
    case "category usage": after.ledger.categories = [{ id: "category", first_used_at: null }]; break;
    case "intent": after.ledger.intents = []; break;
    case "invalid time": after.observedAt = "invalid"; break;
  }
  expect(() => assertCleanupOnlyChanges(before, after)).toThrow();
});
