import { randomUUID } from "node:crypto";
import { openFT12Database } from "./transaction-list-database-fixture";

type Runner = (args: string[], input?: string) => string;
export function openFT13Database(origin: string, env: Record<string, string | undefined> = process.env, run?: Runner) {
  // Reuse the existing container/schema/E2E-identity guards; C has its own opt-in.
  if (env.FT13_E2E_DATABASE_FIXTURES !== "1") throw new Error("FT-13 SQL fixtures require explicit opt-in");
  return openFT12Database(origin, { FT12_E2E_DATABASE_FIXTURES: "1", FT12_E2E_COMPOSE_PROJECT: env.FT13_E2E_COMPOSE_PROJECT }, run);
}

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
function id(value: string) { if (!uuid.test(value)) throw new Error("Invalid fixture UUID"); return `'${value}'`; }
function text(value: string) { if (value.includes("\0")) throw new Error("Invalid fixture text"); return `'${value.replaceAll("'", "''")}'`; }
type Database = ReturnType<typeof openFT13Database>;
export class FT13FixtureScope {
  readonly categories = Array.from({ length: 5 }, () => randomUUID());
  constructor(private readonly db: Database, readonly owners: [string, string], readonly accounts: [string, string, string, string, string], readonly marker: string) {
    owners.forEach(id); accounts.forEach(id);
    if (owners[0] === owners[1] || new Set(accounts).size !== 5 || !/^FT13C-[0-9a-f-]{36}$/.test(marker)) throw new Error("Invalid fixture scope");
    if (db.query(`SELECT count(*) FROM accounts WHERE (user_id=${id(owners[0])} AND id IN (${accounts.slice(0, 4).map(id)})) OR (user_id=${id(owners[1])} AND id=${id(accounts[4])});`) !== "5") throw new Error("Fixture account ownership mismatch");
  }
  seedCategories() {
    const values = this.categories.map((category, index) => {
      const name = `${this.marker.slice(0, 20)} category ${index}`;
      return `(${id(category)},${id(this.owners[index === 4 ? 1 : 0])},${text(index === 1 || index === 4 ? "expense" : "income")},${text(name)},${text(name.toLowerCase())},'#64748b','tag',false)`;
    });
    this.db.query(`INSERT INTO categories(id,user_id,type,name,name_normalized,color,icon,is_system_default) VALUES ${values.join(",")};`);
  }
  archive() {
    this.db.query(`BEGIN; UPDATE accounts SET archived_at=now() WHERE user_id=${id(this.owners[0])} AND id IN (${this.accounts.slice(2, 4).map(id)}); UPDATE categories SET archived_at=now() WHERE user_id=${id(this.owners[0])} AND id IN (${this.categories.slice(2, 4).map(id)}); COMMIT;`);
  }
  snapshot() { return this.db.snapshot(this.owners); }
  archivedBalance(account: string) {
    if (!this.accounts.slice(2, 4).includes(account)) throw new Error("Cannot inspect a non-fixture archived account");
    return this.db.query(`SELECT a.opening_balance_minor + coalesce((SELECT sum(CASE WHEN t.destination_account_id=a.id THEN t.amount_minor ELSE -t.amount_minor END) FROM transactions t WHERE t.user_id=a.user_id AND t.deleted_at IS NULL AND (t.source_account_id=a.id OR t.destination_account_id=a.id)),0) FROM accounts a WHERE a.user_id=${id(this.owners[0])} AND a.id=${id(account)};`);
  }
  cleanup() {
    const accounts = this.accounts.map(id).join(","), owners = this.owners.map(id).join(",");
    // Discover every child under new account IDs, including commits with lost responses.
    const children = `SELECT id FROM transactions WHERE user_id IN (${owners}) AND (source_account_id IN (${accounts}) OR destination_account_id IN (${accounts}))`;
    this.db.query(`BEGIN; DELETE FROM idempotency_records WHERE user_id IN (${owners}) AND resource_id IN (${children}); DELETE FROM transactions WHERE id IN (${children}); DELETE FROM categories WHERE user_id IN (${owners}) AND id IN (${this.categories.map(id)}); DELETE FROM accounts WHERE user_id IN (${owners}) AND id IN (${accounts}); COMMIT;`);
    if (this.db.query(`SELECT count(*) FROM accounts WHERE id IN (${accounts});`) !== "0") throw new Error("Fixture cleanup incomplete");
  }
}
