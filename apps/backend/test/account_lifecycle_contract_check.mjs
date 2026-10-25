import assert from "node:assert/strict";
import account from "../../frontend/lib/api/generated/validators/managed-account.mjs";
import snapshot from "../../frontend/lib/api/generated/validators/managed-account-snapshot.mjs";
import list from "../../frontend/lib/api/generated/validators/managed-accounts.mjs";
import conflict from "../../frontend/lib/api/generated/validators/managed-account-conflict.mjs";
import active from "../../frontend/lib/api/generated/validators/account-summary.mjs";

let assertions = 0;
function check(validator, value, expected) {
  assert.equal(validator(value), expected, JSON.stringify(value));
  assertions++;
}

const current = {
  id: "10000000-0000-0000-0000-000000000001",
  name: "Cash",
  type: "cash",
  openingBalanceMinor: "-1000",
  balanceMinor: "-900",
  trackingStartDate: "2026-09-28",
  version: 2,
  hasBeenUsed: true,
  archived: true,
};
const asOf = "2026-10-25T15:00:00.123456Z";
check(account, current, true);
check(snapshot, { asOf, account: current }, true);
check(list, { asOf, accounts: [] }, true);
check(list, { asOf, accounts: [current, { ...current, archived: false }] }, true);
const changed = {
  code: "RESOURCE_CONFLICT",
  message: "Conflict",
  fieldErrors: {},
  requestId: "request-1",
  currentVersion: 2,
  reason: "balance_changed",
  asOf,
  currentAccount: current,
};
for (const reason of ["version_changed", "balance_changed"]) {
  check(conflict, { ...changed, reason }, true);
}
for (const field of Object.keys(current)) {
  const missing = { ...current };
  delete missing[field];
  check(account, missing, false);
  check(account, { ...current, [field]: null }, false);
}
for (const money of ["0", "-1", "9223372036854775807", "-9223372036854775808"]) {
  check(account, { ...current, balanceMinor: money }, true);
}
for (const money of ["9223372036854775808", "-9223372036854775809", "+1", "1e2", "1.0", 1]) {
  check(account, { ...current, balanceMinor: money }, false);
  check(snapshot, { asOf, account: { ...current, openingBalanceMinor: money } }, false);
}
for (const value of [0, -1, 1.5, 2147483648, "2"]) {
  check(account, { ...current, version: value }, false);
  check(conflict, { ...changed, currentVersion: value }, false);
}
for (const value of ["true", 1, [], {}, null]) {
  check(account, { ...current, archived: value }, false);
}
for (const value of ["not-a-date", "2026-10-25", null, 0]) {
  check(snapshot, { asOf: value, account: current }, false);
  check(list, { asOf: value, accounts: [] }, false);
  check(conflict, { ...changed, asOf: value }, false);
}
check(conflict, { ...changed, reason: "state_changed" }, false);
check(conflict, { ...changed, code: "INTERNAL_ERROR" }, false);
check(list, { asOf, accounts: null }, false);
check(list, { asOf, accounts: [{ ...current, archived: "true" }] }, false);
const { archived, ...legacy } = current;
check(active, legacy, true);
check(active, { ...legacy, balanceMinor: "99999999999999999999999999999", version: 2147483648 }, true);
check(active, { ...legacy, type: [] }, false);
console.log(`PASS ${assertions} account lifecycle standalone validator assertions`);
