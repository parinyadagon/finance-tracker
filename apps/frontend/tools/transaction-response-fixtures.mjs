export const provenance = {
  commit: "2b1e3e6",
  contractBlob: "225c23e3ac45e506cf9cbdb67bf38c7f8d9c8cf2",
  lifecycleBlob: "8d1d8c248db720dce0b90c1eb988310b1f97a1d8",
};

export const summary = {
  id: "opaque-transaction", type: "income", version: 1, amountMinor: "100",
  occurredAt: "2026-10-10T12:00:00+07:00",
  sourceAccountId: null, sourceAccountName: null,
  destinationAccountId: "opaque-account", destinationAccountName: "เงินสด",
  categoryId: "opaque-category", categoryName: "เงินเดือน", note: null,
};
export const category = { id: "opaque-category", name: "เงินเดือน", color: "anything", icon: "anything", version: 1 };
export const filterOption = { id: "opaque-option", name: "ตัวเลือก", archived: false };
export const deletion = { undoToken: "A".repeat(43), undoExpiresAt: "2026-10-10T12:00:10Z", serverTime: "2026-10-10T12:00:00Z" };
export const validByGuard = {
  isIncomeResponse: { id: "opaque-transaction", version: 1 },
  isIncomeCategoryList: [category],
  isRecentTransactionList: [summary],
  isTransactionPage: { items: [summary], total: "1", page: 1, pageSize: 20, hasNextPage: false },
  isTransactionFilterOptions: { accounts: [{ ...filterOption, type: "cash" }], categories: [{ ...filterOption, type: "income" }] },
  isFormPreferences: { lastAccountId: null, categoryIds: [] },
  isDeleteResponse: deletion,
  isUndoToken: deletion.undoToken,
};
export const guardNames = Object.keys(validByGuard);
const fixtures = [];
const add = (guard, name, value, accepted) => fixtures.push({ guard, name, value, accepted });
const patch = (guard, name, changes, accepted) => add(guard, name, { ...validByGuard[guard], ...changes }, accepted);
const pageWith = (items) => ({ items, total: String(items.length), page: 1, pageSize: Math.max(1, items.length), hasNextPage: false });
const summaries = (count) => Array.from({ length: count }, (_, index) => ({ ...summary, id: `transaction-${index}` }));
function summaryCase(name, changes, accepted) {
  const item = { ...summary, ...changes };
  add("isRecentTransactionList", name, [item], accepted);
  add("isTransactionPage", name, pageWith([item]), accepted);
}

for (const guard of guardNames) {
  add(guard, "valid response", structuredClone(validByGuard[guard]), true);
  for (const value of [null, false, true, 0, 1, "", "value", {}, []]) add(guard, `root ${JSON.stringify(value)}`, value, guard === "isIncomeCategoryList" && Array.isArray(value) || guard === "isRecentTransactionList" && Array.isArray(value));
  if (guard === "isUndoToken") continue;
  const base = validByGuard[guard];
  if (Array.isArray(base)) continue;
  patch(guard, "additional fields retained", { privateField: { nested: ["retain"] } }, true);
  for (const key of Object.keys(base)) {
    const missing = { ...base };
    delete missing[key];
    add(guard, `missing ${key}`, missing, false);
    for (const wrong of [null, [], {}, false, 0, ""]) {
      if (JSON.stringify(wrong) === JSON.stringify(base[key])) continue;
      patch(guard, `wrong ${key} ${JSON.stringify(wrong)}`, { [key]: wrong }, guard === "isTransactionFilterOptions" && Array.isArray(wrong));
    }
  }
}

for (const version of [1, 2147483647, 2147483648, Number.MAX_SAFE_INTEGER, 0, -1, 1.5, Number.MAX_SAFE_INTEGER + 1, "1"]) {
  const accepted = typeof version === "number" && Number.isSafeInteger(version) && version > 0;
  patch("isIncomeResponse", `version ${version}`, { version }, accepted);
  add("isIncomeCategoryList", `category version ${version}`, [{ ...category, version }], accepted);
  summaryCase(`summary version ${version}`, { version }, accepted);
}
for (const id of ["", " ", "opaque-id", "not-a-uuid", "00000000-0000-0000-0000-000000000000"]) {
  patch("isIncomeResponse", `id ${JSON.stringify(id)}`, { id }, id.length > 0);
  summaryCase(`summary id ${JSON.stringify(id)}`, { id }, id.length > 0);
}
for (const key of Object.keys(category)) {
  const missing = { ...category };
  delete missing[key];
  add("isIncomeCategoryList", `category missing ${key}`, [missing], false);
  for (const wrong of [null, [], {}, false, 0, ""]) add("isIncomeCategoryList", `category wrong ${key} ${JSON.stringify(wrong)}`, [{ ...category, [key]: wrong }], false);
}
add("isIncomeCategoryList", "duplicate categories retained", [category, category], true);
for (const type of ["income", "expense", "transfer", "adjustment", "Income", "", null, ["income"]]) summaryCase(`type ${JSON.stringify(type)}`, { type }, ["income", "expense", "transfer", "adjustment"].includes(type));
for (const amountMinor of ["0", "-0", "00", "0001", "-0001", "999999999999999999999999999999999999", "-999999999999999999999999999999999999", "+1", "1.0", "1e2", " 1", "1 ", "", 100]) summaryCase(`amount ${JSON.stringify(amountMinor)}`, { amountMinor }, typeof amountMinor === "string" && ["0", "-0", "00", "0001", "-0001", "999999999999999999999999999999999999", "-999999999999999999999999999999999999"].includes(amountMinor));
for (const key of Object.keys(summary)) {
  const missing = { ...summary };
  delete missing[key];
  add("isRecentTransactionList", `summary missing ${key}`, [missing], false);
  add("isTransactionPage", `summary missing ${key}`, pageWith([missing]), false);
}
for (const field of ["sourceAccountId", "sourceAccountName", "destinationAccountId", "destinationAccountName", "categoryId", "categoryName", "note"]) {
  for (const value of [null, "", "opaque-reference", "ชื่อ".repeat(600), 0, {}, []]) summaryCase(`nullable ${field} ${JSON.stringify(value).slice(0, 50)}`, { [field]: value }, value === null || typeof value === "string");
}
summaryCase("summary has no detail archive flags", {}, true);
summaryCase("summary does not impose income detail references", { sourceAccountId: "source", destinationAccountId: null, categoryId: null }, true);
summaryCase("summary does not validate detail archive flags", { sourceAccountArchived: "anything", destinationAccountArchived: {}, categoryArchived: null }, true);
export const timestamps = [
  ["2026-10-10T12:00:00Z", true], ["2026-10-10T12:00:00+07:00", true], ["2026-10-10T12:00:00-00:00", true],
  ["2026-02-30T12:00:00Z", true], ["2025-02-29T12:00:00Z", true], ["2024-02-29T12:00:00Z", true],
  ["2026-04-31T12:00:00Z", true], ["2026-01-32T12:00:00Z", false], ["2026-13-01T12:00:00Z", false],
  ["2026-10-10T24:00:00Z", true], ["2026-10-10T24:00:01Z", false], ["2026-10-10T23:59:60Z", false],
  ["0000-01-01T00:00:00Z", true], ["2026-10-10T12:00:00.12345678901234567890Z", true],
  ["2026-10-10T12:00:00+23:59", true], ["2026-10-10T12:00:00+24:00", false], ["2026-10-10T12:00:00+07:60", false],
  ["2026-10-10t12:00:00z", false], ["2026-10-10 12:00:00Z", false], ["2026-10-10T12:00:00", false], ["2026-10-10", false],
];
for (const [instant, accepted] of timestamps) {
  summaryCase(`timestamp ${instant}`, { occurredAt: instant }, accepted);
  for (const field of ["undoExpiresAt", "serverTime"]) patch("isDeleteResponse", `${field} ${instant}`, { [field]: instant }, accepted && instant.endsWith("Z"));
}
for (const ending of ["\n", "\r", "\r\n", "\u2028", "\u2029"]) {
  summaryCase(`amount final ${JSON.stringify(ending)}`, { amountMinor: "1" + ending }, false);
  summaryCase(`timestamp final ${JSON.stringify(ending)}`, { occurredAt: summary.occurredAt + ending }, false);
  patch("isTransactionPage", `total final ${JSON.stringify(ending)}`, { total: "1" + ending }, false);
  patch("isDeleteResponse", `token final ${JSON.stringify(ending)}`, { undoToken: deletion.undoToken + ending }, false);
  patch("isDeleteResponse", `serverTime final ${JSON.stringify(ending)}`, { serverTime: deletion.serverTime + ending }, false);
}
for (const length of [0, 1, 20, 21, 100, 101]) {
  const items = summaries(length);
  add("isRecentTransactionList", `recent size ${length}`, items, length <= 20);
  add("isTransactionPage", `page size ${length}`, pageWith(items), length <= 100);
}
add("isRecentTransactionList", "recent duplicates permitted", [summary, summary], true);
add("isTransactionPage", "page duplicates rejected", pageWith([summary, summary]), false);
for (const total of ["0", "00", "01", "1", "2", "9007199254740993", "9999999999999999999", "10000000000000000000", "-1", "+1", "1.0", "", 1]) {
  const accepted = ["0", "00", "01", "1", "2", "9007199254740993", "9999999999999999999"].includes(total);
  const empty = total === "0" || total === "00";
  add("isTransactionPage", `total ${JSON.stringify(total)}`, { items: empty ? [] : [summary], total, page: 1, pageSize: 1, hasNextPage: ["2", "9007199254740993", "9999999999999999999"].includes(total) }, accepted);
}
for (const page of [0, -1, 1, 2, 2147483647, 2147483648, 1.5, "1"]) add("isTransactionPage", `page bound ${page}`, { items: [], total: "0", page, pageSize: 1, hasNextPage: false }, typeof page === "number" && Number.isInteger(page) && page >= 1 && page <= 2147483647);
for (const pageSize of [0, -1, 1, 100, 101, 1.5, "1"]) add("isTransactionPage", `pageSize bound ${pageSize}`, { items: [], total: "0", page: 1, pageSize, hasNextPage: false }, typeof pageSize === "number" && Number.isInteger(pageSize) && pageSize >= 1 && pageSize <= 100);
for (const value of [
  { items: [], total: "1", page: 1, pageSize: 20, hasNextPage: false },
  { items: [summary], total: "2", page: 1, pageSize: 20, hasNextPage: true },
  { items: [summary], total: "1", page: 1, pageSize: 20, hasNextPage: true },
  { items: [], total: "1", page: 2, pageSize: 20, hasNextPage: true },
]) add("isTransactionPage", `inconsistent page ${JSON.stringify(value)}`, value, false);
add("isTransactionPage", "page beyond total is empty", { items: [], total: "1", page: 2147483647, pageSize: 100, hasNextPage: false }, true);
add("isTransactionPage", "partial final page", { items: [summary], total: "21", page: 2, pageSize: 20, hasNextPage: false }, true);
for (const group of ["accounts", "categories"]) {
  const allowed = group === "accounts" ? ["cash", "bank", "e_wallet"] : ["income", "expense"];
  for (const type of ["cash", "bank", "e_wallet", "income", "expense", "transfer", "", null, ["cash"]]) patch("isTransactionFilterOptions", `${group} type ${JSON.stringify(type)}`, { [group]: [{ ...filterOption, type }] }, allowed.includes(type));
  const option = { ...filterOption, type: allowed[0] };
  for (const key of Object.keys(option)) {
    const missing = { ...option };
    delete missing[key];
    patch("isTransactionFilterOptions", `${group} missing ${key}`, { [group]: [missing] }, false);
  }
  for (const archived of [true, false, "false", 0, null]) patch("isTransactionFilterOptions", `${group} archived ${archived}`, { [group]: [{ ...option, archived }] }, typeof archived === "boolean");
  patch("isTransactionFilterOptions", `${group} duplicates`, { [group]: [option, option] }, false);
  patch("isTransactionFilterOptions", `${group} empty`, { [group]: [] }, true);
}
add("isTransactionFilterOptions", "IDs may repeat across groups", validByGuard.isTransactionFilterOptions, true);
for (const lastAccountId of [null, "opaque", " ", "", 0, []]) patch("isFormPreferences", `lastAccountId ${JSON.stringify(lastAccountId)}`, { lastAccountId }, lastAccountId === null || typeof lastAccountId === "string" && lastAccountId.length > 0);
for (const [categoryIds, accepted] of [[[], true], [["opaque"], true], [[" "], true], [[""], false], [["same", "same"], false], [["a", "A"], true], [[null], false], [[1], false]]) patch("isFormPreferences", `categoryIds ${JSON.stringify(categoryIds)}`, { categoryIds }, accepted);
for (const suffix of "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_") {
  const token = "_".repeat(42) + suffix;
  const accepted = "AEIMQUYcgkosw048".includes(suffix);
  add("isUndoToken", `canonical final character ${suffix}`, token, accepted);
  patch("isDeleteResponse", `canonical final character ${suffix}`, { undoToken: token }, accepted);
}
for (const token of ["A".repeat(42), "A".repeat(44), "A".repeat(43) + "=", "/".repeat(42) + "A", "+".repeat(42) + "A", deletion.undoToken + "\n"]) {
  add("isUndoToken", `invalid token ${JSON.stringify(token)}`, token, false);
  patch("isDeleteResponse", `invalid token ${JSON.stringify(token)}`, { undoToken: token }, false);
}
patch("isDeleteResponse", "timestamps need not be ordered", { undoExpiresAt: "2020-01-01T00:00:00Z" }, true);
export const jsonCases = fixtures;
export const cases = jsonCases;

export function directCases() {
  const result = [];
  const push = (guard, name, value, accepted) => result.push({ guard, name, value, accepted });
  const functionWith = (fields) => Object.defineProperties(() => {}, Object.getOwnPropertyDescriptors(fields));
  for (const guard of guardNames) {
    for (const value of [undefined, NaN, Infinity, -Infinity, 1n, Symbol("response"), () => {}]) push(guard, `direct root ${String(value)}`, value, false);
    const base = structuredClone(validByGuard[guard]);
    if (guard === "isUndoToken") continue;
    if (!Array.isArray(base)) {
      push(guard, "inherited response fields", Object.create(base), true);
      push(guard, "null prototype response", Object.assign(Object.create(null), base), true);
      push(guard, "frozen response", Object.freeze(base), true);
      push(guard, "assigned array root", Object.assign([], base), false);
      push(guard, "assigned function root", functionWith(base), false);
      for (const field of Object.keys(base)) push(guard, `undefined ${field}`, { ...base, [field]: undefined }, false);
    } else {
      push(guard, "frozen list and item", Object.freeze(base.map((value) => Object.freeze(value))), true);
      push(guard, "inherited list item", [Object.create(base[0])], true);
      push(guard, "null prototype list item", [Object.assign(Object.create(null), base[0])], true);
      push(guard, "assigned function list item", [functionWith(base[0])], false);
      push(guard, "assigned array list item", [Object.assign([], base[0])], false);
      push(guard, "undefined list item", [undefined], false);
      push(guard, "sparse list", Array(1), true);
    }
  }
  for (const version of [undefined, NaN, Infinity, -Infinity, 1n]) {
    push("isIncomeResponse", `nonJSON version ${String(version)}`, { ...validByGuard.isIncomeResponse, version }, false);
    push("isIncomeCategoryList", `nonJSON category version ${String(version)}`, [{ ...category, version }], false);
    push("isRecentTransactionList", `nonJSON summary version ${String(version)}`, [{ ...summary, version }], false);
  }
  for (const amountMinor of [undefined, 100n]) push("isRecentTransactionList", `nonJSON amount ${String(amountMinor)}`, [{ ...summary, amountMinor }], false);
  for (const field of ["page", "pageSize", "total"]) {
    for (const value of [NaN, Infinity, -Infinity, 1n]) push("isTransactionPage", `nonJSON ${field} ${String(value)}`, { ...validByGuard.isTransactionPage, [field]: value }, false);
  }
  push("isTransactionPage", "single sparse page item", { items: Array(1), total: "1", page: 1, pageSize: 1, hasNextPage: false }, true);
  push("isTransactionPage", "duplicate sparse page items", { items: Array(2), total: "2", page: 1, pageSize: 2, hasNextPage: false }, false);
  push("isFormPreferences", "single sparse preference", { lastAccountId: null, categoryIds: Array(1) }, true);
  push("isFormPreferences", "duplicate sparse preferences", { lastAccountId: null, categoryIds: Array(2) }, false);
  push("isTransactionFilterOptions", "single sparse option", { accounts: Array(1), categories: [] }, true);
  push("isTransactionFilterOptions", "duplicate sparse options", { accounts: Array(2), categories: [] }, false);
  for (const guard of ["isRecentTransactionList", "isTransactionPage"]) {
    const item = { ...summary, note: undefined };
    push(guard, "undefined nullable summary field", guard === "isTransactionPage" ? pageWith([item]) : [item], false);
    const frozen = Object.freeze({ ...summary, extra: Object.freeze({ values: Object.freeze([1n, undefined, NaN]) }) });
    push(guard, "deep frozen summary extras", guard === "isTransactionPage" ? Object.freeze({ ...pageWith(Object.freeze([frozen])) }) : Object.freeze([frozen]), true);
    for (const [name, item, accepted] of [
      ["inherited summary", Object.create(summary), true],
      ["null prototype summary", Object.assign(Object.create(null), summary), true],
      ["assigned function summary", functionWith(summary), false],
      ["assigned array summary", Object.assign([], summary), false],
      ["explicit undefined summary", undefined, false],
    ]) push(guard, name, guard === "isTransactionPage" ? pageWith([item]) : [item], accepted);
  }
  for (const group of ["accounts", "categories"]) {
    const option = { ...filterOption, type: group === "accounts" ? "cash" : "income" };
    for (const [name, item, accepted] of [
      ["inherited option", Object.create(option), true],
      ["null prototype option", Object.assign(Object.create(null), option), true],
      ["assigned function option", functionWith(option), false],
      ["assigned array option", Object.assign([], option), false],
      ["explicit undefined option", undefined, false],
    ]) push("isTransactionFilterOptions", `${group} ${name}`, { ...validByGuard.isTransactionFilterOptions, [group]: [item] }, accepted);
  }
  push("isRecentTransactionList", "twenty sparse recent items", Array(20), true);
  push("isRecentTransactionList", "twenty-one sparse recent items", Array(21), false);
  push("isIncomeCategoryList", "unbounded sparse categories", Array(1000), true);
  push("isIncomeCategoryList", "sparse categories do not hide explicit undefined", [, undefined], false);
  push("isRecentTransactionList", "sparse recent does not hide explicit undefined", [, undefined], false);
  push("isTransactionPage", "sparse page does not hide explicit undefined", { items: [, undefined], total: "2", page: 1, pageSize: 2, hasNextPage: false }, false);
  push("isTransactionFilterOptions", "sparse options do not hide explicit undefined", { accounts: [, undefined], categories: [] }, false);
  push("isFormPreferences", "sparse preferences do not hide explicit undefined", { lastAccountId: null, categoryIds: [, undefined] }, false);
  return result;
}
