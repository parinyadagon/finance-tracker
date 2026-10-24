import assert from "node:assert/strict";
import created from "../../frontend/lib/api/generated/validators/reconciliation-created.mjs";
import noOp from "../../frontend/lib/api/generated/validators/reconciliation-no-op.mjs";
import conflict from "../../frontend/lib/api/generated/validators/transaction-conflict.mjs";

const id = "10000000-0000-4000-8000-000000000001";
const snapshot = { accountId: id, occurredAt: "2026-10-24T08:00:00.123456Z", calculatedBalanceMinor: "1000000", actualBalanceMinor: "980000", differenceMinor: "-20000" };
const validCreated = { ...snapshot, status: "created", adjustment: { id, version: 1 } };
const validNoOp = { ...snapshot, status: "no-op", actualBalanceMinor: "1000000", differenceMinor: "0", adjustment: null };
let checks = 0;
function check(validator, value, expected) {
  assert.equal(validator(value), expected);
  checks++;
}
check(created, validCreated, true);
check(noOp, validNoOp, true);
check(created, { ...validCreated, differenceMinor: "20000" }, true);
for (const [validator, value] of [[created, validCreated], [noOp, validNoOp]]) {
  for (const field of ["calculatedBalanceMinor", "actualBalanceMinor"]) {
    for (const balance of ["0", "-1", "9223372036854775807", "-9223372036854775808", "9223372036854775806", "-9223372036854775807"]) {
      check(validator, { ...value, [field]: balance }, true);
    }
    for (const balance of ["9223372036854775808", "-9223372036854775809", "9999999999999999999", "-9999999999999999999", "10000000000000000000", "-10000000000000000000"]) {
      check(validator, { ...value, [field]: balance }, false);
    }
  }
}
for (const [validator, value] of [[created, validCreated], [noOp, validNoOp]]) {
  for (const field of ["accountId", "occurredAt", "calculatedBalanceMinor", "actualBalanceMinor", "differenceMinor", "status", "adjustment"]) {
    const missing = { ...value };
    delete missing[field];
    check(validator, missing, false);
  }
  check(validator, { ...value, occurredAt: "2026-10-24T08:00:00.1234567Z" }, false);
  check(validator, { ...value, actualBalanceMinor: "+1" }, false);
  check(validator, { ...value, accountId: "not-an-id" }, false);
  check(validator, { ...value, status: "other" }, false);
}
check(created, validNoOp, false);
check(noOp, validCreated, false);
check(created, { ...validCreated, adjustment: null }, false);
check(created, { ...validCreated, differenceMinor: "0" }, false);
check(created, { ...validCreated, differenceMinor: "100000000000000" }, false);
check(created, { ...validCreated, adjustment: { id, version: 2 } }, false);
check(noOp, { ...validNoOp, adjustment: { id, version: 1 } }, false);
check(noOp, { ...validNoOp, differenceMinor: "1" }, false);
const detail = { id, type: "adjustment", amountMinor: "20000", sourceAccountId: id, sourceAccountName: "Cash", destinationAccountId: null, destinationAccountName: null, categoryId: null, categoryName: null, note: "counted", occurredAt: snapshot.occurredAt, version: 2, sourceAccountArchived: false, destinationAccountArchived: false, categoryArchived: false };
const validConflict = { code: "RESOURCE_CONFLICT", message: "Conflict", fieldErrors: {}, requestId: "synthetic-request-id", currentVersion: 2, currentTransaction: detail };
check(conflict, validConflict, true);
check(conflict, { ...validConflict, code: "OTHER" }, false);
check(conflict, { ...validConflict, currentVersion: 0 }, false);
check(conflict, { ...validConflict, currentTransaction: { ...detail, type: "invalid" } }, false);
console.log(JSON.stringify({ status: "passed", assertions: checks, source: "generated standalone validators", frontendProductionLogicChanged: false }));
