import { randomUUID } from "node:crypto";
import { spawnSync } from "node:child_process";
import type { CleanupAwareSnapshot } from "./transaction-list-snapshot";

type Runner = (args: string[], input?: string) => string;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
function id(value: string) {
  if (!uuid.test(value)) throw new Error("Invalid fixture UUID");
  return value;
}
function sql(value: string) {
  if (value.includes("\0")) throw new Error("Invalid fixture text");
  return `'${value.replaceAll("'", "''")}'`;
}
const runDocker: Runner = (args, input) => {
  const result = spawnSync("docker", args, { input, encoding: "utf8", timeout: 30_000, maxBuffer: 4 * 1024 * 1024 });
  // Never echo command input, environment, database errors or Docker config.
  if (result.error || result.status !== 0) throw new Error("FT-12 fixture Docker/SQL command failed");
  return result.stdout.trim();
};

export function fixtureProject(origin: string, env: Record<string, string | undefined>) {
  if (env.FT12_E2E_DATABASE_FIXTURES !== "1") throw new Error("FT-12 SQL fixtures require explicit opt-in");
  const target = new URL(origin);
  if (target.origin !== "https://preview.finance-tracker.localhost") throw new Error("FT-12 SQL fixtures require local HTTPS Preview");
  const project = env.FT12_E2E_COMPOSE_PROJECT ?? env.COMPOSE_PROJECT_NAME;
  if (!project || !/^(finance-tracker-backend|finance-tracker-ci-\d+-\d+)$/.test(project)) throw new Error("FT-12 SQL fixtures require an explicit local/CI Compose project");
  return project;
}

type CleanupAccount = { owner: string; account: string };

export function openFT12Database(origin: string, env: Record<string, string | undefined> = process.env, run: Runner = runDocker) {
  const project = fixtureProject(origin, env);
  const containers = run(["ps", "--filter", `label=com.docker.compose.project=${project}`, "--filter", "label=com.docker.compose.service=postgres-preview", "--format", "{{.ID}}"]);
  if (!/^[0-9a-f]{12,64}$/.test(containers)) throw new Error("Expected exactly one Preview PostgreSQL container");
  const labels = JSON.parse(run(["inspect", "--format", "{{json .Config.Labels}}", containers])) as Record<string, string>;
  if (labels["com.docker.compose.project"] !== project || labels["com.docker.compose.service"] !== "postgres-preview") throw new Error("Preview container identity mismatch");
  function query(statement: string) {
    return run(["exec", "-i", containers, "psql", "-X", "-qAt", "-U", "postgres", "-d", "finance_preview", "-v", "ON_ERROR_STOP=1"], `SET standard_conforming_strings=on;\n${statement}`);
  }
  if (query("SELECT current_database();") !== "finance_preview" || query("SELECT max(version_id) FROM goose_db_version WHERE is_applied;") !== "8") throw new Error("Preview database/schema identity mismatch");
  function resolveOwner(accountId: string, username: string) {
    if (!/^(e2e_|user4_)[a-z0-9]+$/.test(username)) throw new Error("SQL fixtures require Auth suite identities");
    const owner = query(`SELECT a.user_id FROM accounts a JOIN users u ON u.id=a.user_id WHERE a.id=${sql(id(accountId))}::uuid AND u.username=${sql(username)};`);
    return id(owner);
  }
  function ledgerJSON(owners: string[], exact = false) {
    owners.forEach(id);
    const scope = owners.map(sql).join(",");
    // Preserve canonical row JSON as text so parsing the envelope cannot round
    // BIGINT money or numeric values inside idempotency response metadata.
    const row = (alias: string) => exact ? `to_jsonb(${alias})::text` : `to_jsonb(${alias})`;
    const transaction = exact ? `jsonb_build_object('id',t.id,'deleted_at',t.deleted_at,'undo_expires_at',t.undo_expires_at,'row',to_jsonb(t)::text)` : row("t");
    return `jsonb_build_object('transactions',(SELECT coalesce(jsonb_agg(${transaction} ORDER BY id),'[]') FROM transactions t WHERE user_id IN (${scope})), 'accounts',(SELECT jsonb_agg(${row("a")} ORDER BY id) FROM accounts a WHERE user_id IN (${scope})), 'categories',(SELECT jsonb_agg(${row("c")} ORDER BY id) FROM categories c WHERE user_id IN (${scope})), 'intents',(SELECT coalesce(jsonb_agg(${row("i")} ORDER BY idempotency_key),'[]') FROM idempotency_records i WHERE user_id IN (${scope})))`;
  }
  function snapshot(owners: string[]) { return query(`SELECT ${ledgerJSON(owners)};`); }
  function cleanupAwareSnapshot(owners: string[]): CleanupAwareSnapshot {
    return JSON.parse(query(`SELECT jsonb_build_object('observedAt',clock_timestamp(),'ledger',${ledgerJSON(owners, true)});`));
  }
  function cleanupAccounts(entries: CleanupAccount[]) {
    if (!entries.length) return;
    for (const entry of entries) { id(entry.owner); id(entry.account); }
    query(`DELETE FROM accounts WHERE ${entries.map(({ owner, account }) => `(user_id=${sql(owner)} AND id=${sql(account)})`).join(" OR ")};`);
  }
  return { query, resolveOwner, snapshot, cleanupAwareSnapshot, cleanupAccounts };
}

type Database = ReturnType<typeof openFT12Database>;
export type FixtureRow = { id: string; type: string; amountMinor: string; occurredAt: string; note: string };
export class FT12FixtureScope {
  readonly categories = [randomUUID(), randomUUID(), randomUUID(), randomUUID()];
  readonly rows: FixtureRow[] = [];
  constructor(private readonly db: Database, readonly owners: [string, string], readonly accounts: [string, string, string], readonly marker: string) {
    owners.forEach(id); accounts.forEach(id);
    if (owners[0] === owners[1] || new Set(accounts).size !== 3 || !/^FT12C-[0-9a-f-]{36}$/.test(marker)) throw new Error("Invalid fixture scope");
    const verified = db.query(`SELECT count(*) FROM accounts WHERE (user_id=${sql(owners[0])} AND id IN (${accounts.slice(0, 2).map(sql).join(",")})) OR (user_id=${sql(owners[1])} AND id=${sql(accounts[2])});`);
    if (verified !== "3") throw new Error("Fixture account ownership mismatch");
  }
  seedCategories() {
    const same = `${this.marker.slice(0, 20)} หมวดซ้ำ`;
    const values = this.categories.map((category, index) => `(${sql(category)},${sql(this.owners[index === 3 ? 1 : 0])},${sql(index === 0 ? "income" : "expense")},${sql(index < 2 ? same : `${this.marker.slice(0, 20)} ${index}`)},${sql(index < 2 ? same.toLowerCase() : `${this.marker.slice(0, 20)} ${index}`.toLowerCase())},'#64748b','tag',false)`);
    this.db.query(`INSERT INTO categories(id,user_id,type,name,name_normalized,color,icon,is_system_default) VALUES ${values.join(",")};`);
    return same;
  }
  remember(row: FixtureRow) {
    id(row.id);
    const accounts = this.accounts.map(sql).join(",");
    const verified = this.db.query(`SELECT count(*) FROM transactions WHERE id=${sql(row.id)} AND user_id IN (${this.owners.map(sql).join(",")}) AND (source_account_id IN (${accounts}) OR destination_account_id IN (${accounts})) AND left(note,${this.marker.length})=${sql(this.marker)};`);
    if (verified !== "1") throw new Error("Fixture transaction ownership/marker mismatch");
    this.rows.push(row);
  }
  seedSpecial(type: "transfer" | "adjustment", amount: string, instant: string, direction: "both" | "minus" | "plus", suffix: string) {
    const row = { id: randomUUID(), type, amountMinor: amount, occurredAt: instant, note: `${this.marker} ${suffix}` };
    const source = direction === "plus" ? "NULL" : `${sql(this.accounts[0])}::uuid`;
    const destination = direction === "minus" ? "NULL" : `${sql(this.accounts[1])}::uuid`;
    this.db.query(`INSERT INTO transactions(id,user_id,type,amount_minor,source_account_id,destination_account_id,note,occurred_at) VALUES (${sql(row.id)},${sql(this.owners[0])},${sql(type)},${sql(amount)}::bigint,${source},${destination},${sql(row.note)},${sql(instant)}::timestamptz);`);
    this.remember(row);
    return row;
  }
  archive() {
    this.db.query(`BEGIN; UPDATE accounts SET archived_at=now() WHERE user_id=${sql(this.owners[0])} AND id=${sql(this.accounts[1])}; UPDATE categories SET archived_at=now() WHERE user_id=${sql(this.owners[0])} AND id=${sql(this.categories[2])}; COMMIT;`);
  }
  softDelete(rowId: string) {
    if (!this.rows.some(row => row.id === id(rowId))) throw new Error("Cannot mutate a non-fixture transaction");
    this.db.query(`UPDATE transactions SET deleted_at=now(),undo_expires_at=now()+interval '10 seconds',undo_token_hash=decode(repeat('02',32),'hex'),version=version+1 WHERE user_id IN (${this.owners.map(sql).join(",")}) AND id=${sql(rowId)};`);
  }
  snapshot() {
    // Only ledger metadata, no auth sessions/tokens/password hashes.
    return this.db.snapshot(this.owners);
  }
  cleanupAwareSnapshot() { return this.db.cleanupAwareSnapshot(this.owners); }
  cleanup() {
    const accounts = this.accounts.map(sql).join(",");
    const owners = this.owners.map(sql).join(",");
    // Children are discovered only under the three new account IDs, including
    // API writes that may have committed before a response/assertion failed.
    const children = `SELECT id FROM transactions WHERE user_id IN (${owners}) AND (source_account_id IN (${accounts}) OR destination_account_id IN (${accounts}))`;
    const manifest = this.rows.length ? ` UNION SELECT unnest(ARRAY[${this.rows.map(row => sql(row.id)).join(",")}]::uuid[])` : "";
    this.db.query(`BEGIN; DELETE FROM idempotency_records WHERE user_id IN (${owners}) AND resource_id IN (${children}${manifest}); DELETE FROM transactions WHERE id IN (${children}); DELETE FROM categories WHERE user_id IN (${owners}) AND id IN (${this.categories.map(sql).join(",")}); DELETE FROM accounts WHERE user_id IN (${owners}) AND id IN (${accounts}); COMMIT;`);
    if (this.db.query(`SELECT count(*) FROM accounts WHERE id IN (${accounts});`) !== "0") throw new Error("Fixture cleanup incomplete");
  }
}
