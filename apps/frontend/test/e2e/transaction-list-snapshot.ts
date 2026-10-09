import { isDeepStrictEqual } from "node:util";

type SnapshotRow = { id: string; deleted_at?: string | null; undo_expires_at?: string | null; [key: string]: unknown };
type SnapshotLedger = { transactions: SnapshotRow[]; accounts: unknown; categories: unknown; intents: unknown };

export type CleanupAwareSnapshot = {
  observedAt: string;
  ledger: SnapshotLedger;
};

function databaseInstant(value: string | null | undefined): bigint | null {
  if (!value) return null;
  const millis = Date.parse(value);
  if (!Number.isFinite(millis)) return null;
  // PostgreSQL includes microseconds; retain sub-millisecond precision when
  // deciding whether a missing row could legally have expired.
  const fraction = /\.(\d+)(?:Z|[+-]\d{2}:\d{2})$/.exec(value)?.[1] ?? "";
  return BigInt(millis) * BigInt(1000000) + BigInt(fraction.padEnd(9, "0").slice(3, 9));
}

// Compare unchanged reads while allowing only expired soft-deleted rows to be
// physically purged. Existing rows (including deleted metadata) stay exact.
export function assertCleanupOnlyChanges(before: CleanupAwareSnapshot, after: CleanupAwareSnapshot) {
  const now = databaseInstant(after.observedAt);
  if (now === null) throw new Error("Invalid database snapshot time");
  for (const key of ["accounts", "categories", "intents"] as const) {
    if (!isDeepStrictEqual(before.ledger[key], after.ledger[key])) throw new Error(`Unexpected ${key} change`);
  }
  const remaining = new Map(after.ledger.transactions.map(row => [row.id, row]));
  if (remaining.size !== after.ledger.transactions.length) throw new Error("Duplicate transaction in snapshot");
  for (const row of before.ledger.transactions) {
    const actual = remaining.get(row.id);
    if (actual) {
      if (!isDeepStrictEqual(row, actual)) throw new Error("Unexpected transaction change");
      remaining.delete(row.id);
    } else {
      const expires = databaseInstant(row.undo_expires_at);
      if (databaseInstant(row.deleted_at) === null || expires === null || expires > now) throw new Error("Unexpected missing transaction");
    }
  }
  if (remaining.size) throw new Error("Unexpected new transaction");
}
