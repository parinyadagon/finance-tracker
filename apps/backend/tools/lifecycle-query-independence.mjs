import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

for (const name of ["TEST_DATABASE_URL", "TEST_MIGRATION_DATABASE_URL", "TEST_DATABASE_RUNTIME_ROLE"]) {
  assert(process.env[name], `${name} is required for PostgreSQL verification`);
}

const backend = fileURLToPath(new URL("../", import.meta.url));
const source = fileURLToPath(new URL("../internal/ledger/adapter/postgres/transaction_detail_repository.go", import.meta.url));
const original = readFileSync(source, "utf8");
const declaration = /const transactionDetailQuery = `[^`]+`/;
const match = original.match(declaration);
assert(match, "transactionDetailQuery declaration was not found");
const changedQuery = match[0]
  .replace("t.version,", "t.version AS version,")
  .replace("t.id=$2", "t.id = $2");
assert.notEqual(changedQuery, match[0], "detail query mutation must change its SQL spelling");

let result;
try {
  writeFileSync(source, original.replace(declaration, () => changedQuery));
  result = spawnSync("go", ["test", "-count=1", "-json", "-run", "^TestTransactionLifecycleSnapshot", "./internal/ledger/adapter/postgres"], {
    cwd: backend,
    encoding: "utf8",
    maxBuffer: 10 * 1024 * 1024,
  });
} finally {
  writeFileSync(source, original);
}

if (result.error) throw result.error;
process.stdout.write(result.stdout);
process.stderr.write(result.stderr);
const events = result.stdout.split("\n").filter(Boolean).map((line) => JSON.parse(line));
const passes = events.filter((event) => event.Action === "pass" && event.Test);
const skips = events.filter((event) => event.Action === "skip");
assert(passes.length > 0, "snapshot tests must execute");
assert.equal(skips.length, 0, "PostgreSQL tests must not skip");
assert.equal(result.status, 0, "lifecycle snapshots must survive detail SQL projection and formatting changes");
console.log(`PASS: ${passes.length} snapshot tests survived detail SQL mutation; original source restored`);
