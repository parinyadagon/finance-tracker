export const account = {
  id: "opaque-account", name: "บัญชีทดสอบ", type: "cash", openingBalanceMinor: "0",
  balanceMinor: "-100", trackingStartDate: "2026-10-12", version: 1, hasBeenUsed: false,
};

const variants = [
  ["bank", { type: "bank" }], ["e-wallet", { type: "e_wallet" }],
  ["whitespace-labels", { id: " ", name: " " }], ["long-label", { name: "ก".repeat(1000) }],
  ["signed-zero", { openingBalanceMinor: "-0", balanceMinor: "-000" }],
  ["leading-zero", { openingBalanceMinor: "0001", balanceMinor: "-0001" }],
  ["unbounded-money", { openingBalanceMinor: "9".repeat(1000), balanceMinor: `-${"9".repeat(1000)}` }],
  ["lexical-date", { trackingStartDate: "0000-99-99" }],
  ["non-calendar-date", { trackingStartDate: "2026-02-30" }],
  ["large-version", { version: 2147483648 }], ["unsafe-version", { version: Number.MAX_SAFE_INTEGER + 1 }],
  ["maximum-number-version", { version: Number.MAX_VALUE }],
  ["used", { hasBeenUsed: true }], ["extras", { privateField: "must-not-be-projected", nested: { secret: true } }],
];
export const jsonAccountFixtures = [
  { name: "ordinary", value: account, accepted: true },
  ...variants.map(([name, fields]) => ({ name, value: { ...account, ...fields }, accepted: true })),
  ...[null, false, 1, "account", [], [{}]].map((value, index) => ({ name: `invalid-root-${index}`, value, accepted: false })),
  { name: "money-final-newline", value: { ...account, balanceMinor: "123\n" }, accepted: false },
  { name: "date-final-newline", value: { ...account, trackingStartDate: "2026-10-12\n" }, accepted: false },
];
const invalidValues = [null, false, true, 0, 1.5, "", [], ["cash"], {}, { toString: "cash" }];
for (const field of Object.keys(account)) {
  jsonAccountFixtures.push({ name: `missing-${field}`, value: Object.fromEntries(Object.entries(account).filter(([name]) => name !== field)), accepted: false });
  for (const [index, value] of invalidValues.entries()) {
    const accepted = field === "hasBeenUsed" && typeof value === "boolean";
    jsonAccountFixtures.push({ name: `${field}-primitive-${index}`, value: { ...account, [field]: value }, accepted });
  }
}
for (const [field, values] of [
  ["type", ["income", "Cash", "wallet"]],
  ["openingBalanceMinor", ["+1", "1.0", "-", " 1", "1 ", "1e3"]],
  ["balanceMinor", ["+1", "1.0", "-", " 1", "1 ", "1e3"]],
  ["trackingStartDate", ["2026-1-12", "2026-10-1", "2026/10/12", "2026-10-12T00:00:00Z"]],
  ["version", [-1, 0, 0.5, "1"]],
]) for (const [index, value] of values.entries()) jsonAccountFixtures.push({ name: `${field}-invalid-${index}`, value: { ...account, [field]: value }, accepted: false });

export function directAccountFixtures() {
  const values = [];
  for (const field of Object.keys(account)) {
    for (const [index, value] of [undefined, NaN, Infinity, -Infinity, BigInt(1)].entries()) {
      values.push({ name: `${field}-direct-${index}`, value: { ...account, [field]: value }, accepted: false });
    }
  }
  const assignedArray = Object.assign([], account);
  const assignedFunction = Object.defineProperties(() => undefined, Object.getOwnPropertyDescriptors(account));
  return [...values,
    { name: "inherited-fields", value: Object.create(account), accepted: true },
    { name: "null-prototype", value: Object.assign(Object.create(null), account), accepted: true },
    { name: "frozen-object", value: Object.freeze({ ...account }), accepted: true },
    { name: "assigned-array", value: assignedArray, accepted: false },
    { name: "assigned-function", value: assignedFunction, accepted: false },
  ];
}

export function accountListFixtures() {
  return [
    { name: "empty", value: [], accepted: true },
    { name: "ordinary", value: [account], accepted: true },
    { name: "duplicates", value: [account, account], accepted: true },
    { name: "unbounded", value: Array.from({ length: 150 }, () => account), accepted: true },
    { name: "sparse", value: new Array(3), accepted: true },
    { name: "sparse-valid", value: Object.assign(new Array(3), { 2: account }), accepted: true },
    { name: "undefined-member", value: [undefined], accepted: false },
    { name: "invalid-member", value: [account, { ...account, type: ["cash"] }], accepted: false },
    { name: "null", value: null, accepted: false },
    { name: "object", value: { 0: account, length: 1 }, accepted: false },
  ];
}
