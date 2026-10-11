export const detail = {
  id: "11111111-1111-4111-8111-111111111111", type: "income", amountMinor: "100",
  sourceAccountId: null, sourceAccountName: null,
  destinationAccountId: "22222222-2222-4222-8222-222222222222", destinationAccountName: "Cash",
  categoryId: "33333333-3333-4333-8333-333333333333", categoryName: "Salary", note: null,
  occurredAt: "2026-10-10T12:00:00+07:00", version: 1,
  sourceAccountArchived: false, destinationAccountArchived: false, categoryArchived: false,
};

const fixtures = [];
const add = (name, value) => fixtures.push({ name, value });
const patch = (name, changes) => add(name, { ...detail, ...changes });
add("valid income", detail);
patch("valid expense", { type: "expense", sourceAccountId: detail.destinationAccountId, destinationAccountId: null });
for (const type of ["transfer", "adjustment"]) {
  patch(`${type} null references`, { type, sourceAccountId: null, destinationAccountId: null, categoryId: null });
  patch(`${type} all references`, { type, sourceAccountId: detail.destinationAccountId });
}
patch("extra fields preserved", { privateField: "never project me", extra: { nested: true } });
patch("uppercase UUID", { id: "AAAAAAAA-AAAA-AAAA-AAAA-AAAAAAAAAAAA" });
patch("nil UUID", { id: "00000000-0000-0000-0000-000000000000" });
for (const [name, value] of Object.entries(detail)) {
  const missing = { ...detail };
  delete missing[name];
  add(`missing ${name}`, missing);
  patch(`null ${name}`, { [name]: null });
  for (const wrong of [[], {}, true, false, 0, ""]) {
    if (typeof wrong === typeof value && !Array.isArray(wrong)) continue;
    patch(`wrong ${name} ${JSON.stringify(wrong)}`, { [name]: wrong });
  }
}
for (const type of ["Income", "", "unknown", ["income"], ["income", "expense"], 1]) patch(`enum ${JSON.stringify(type)}`, { type });
for (const amountMinor of ["0", "00", "00000000000000", "1", "01", "00000000000001", "99999999999999", "100000000000000", "000000000000001", "-1", "+1", "1.0", " 1", "1 ", "1e2", "ูก", "๏ผ‘", "", 1]) {
  patch(`amount ${JSON.stringify(amountMinor)}`, { amountMinor });
}
for (const version of [0, -1, 1, 2147483647, 2147483648, 9007199254740991, 1.5, "1", null]) patch(`version ${JSON.stringify(version)}`, { version });
for (const field of ["sourceAccountId", "destinationAccountId", "categoryId"]) {
  for (const value of [null, "", "opaque-id", detail.id]) patch(`reference ${field} ${JSON.stringify(value)}`, { [field]: value });
}
for (const field of ["sourceAccountName", "destinationAccountName", "categoryName", "note"]) {
  patch(`empty label ${field}`, { [field]: "" });
}
export const timestamps = [
  "2026-10-10T12:00:00Z", "2026-10-10T12:00:00+07:00", "2026-10-10T12:00:00-00:00",
  "2026-02-30T12:00:00Z", "2025-02-29T12:00:00Z", "2024-02-29T12:00:00Z",
  "2026-04-31T12:00:00Z", "2026-01-32T12:00:00Z", "2026-13-01T12:00:00Z",
  "2026-10-10T24:00:00Z", "2026-10-10T24:00:01Z", "2026-10-10T23:59:60Z",
  "0000-01-01T00:00:00Z", "2026-10-10T12:00:00.12345678901234567890Z",
  "2026-10-10T12:00:00+23:59", "2026-10-10T12:00:00+24:00", "2026-10-10T12:00:00+07:60",
  "2026-10-10t12:00:00z", "2026-10-10 12:00:00Z", "2026-10-10T12:00:00", "2026-10-10",
];
for (const occurredAt of timestamps) patch(`timestamp ${occurredAt}`, { occurredAt });
for (const ending of ["\n", "\r", "\r\n", "\u2028", "\u2029"]) {
  for (const amount of ["1", "99999999999999", "0"]) patch(`amount final ${JSON.stringify(ending)} ${amount}`, { amountMinor: amount + ending });
  patch(`UUID final ${JSON.stringify(ending)}`, { id: detail.id + ending });
  patch(`timestamp final ${JSON.stringify(ending)}`, { occurredAt: detail.occurredAt + ending });
}
for (const value of [null, [], {}, "", true, 0]) add(`root ${JSON.stringify(value)}`, value);
export const jsonFixtures = fixtures;
export function directFixtures() {
  return [
    { name: "undefined root", value: undefined },
    ...[NaN, Infinity, -Infinity, undefined].map((version) => ({ name: `nonJSON version ${String(version)}`, value: { ...detail, version } })),
    { name: "undefined amount", value: { ...detail, amountMinor: undefined } },
    { name: "BigInt amount", value: { ...detail, amountMinor: 100n } },
    { name: "inherited DTO fields", value: Object.create(detail) },
    { name: "null prototype DTO", value: Object.assign(Object.create(null), detail) },
  ];
}

export const modeledSuccessHeavyFixtures = Array.from({ length: 100 }, (_, index) => {
  const type = index < 45 ? "income" : index < 90 ? "expense" : index < 95 ? "transfer" : "adjustment";
  const value = {
    ...detail, type, version: index + 1, amountMinor: String(100 + index * 7919),
    sourceAccountId: type === "income" ? null : detail.destinationAccountId,
    sourceAccountName: type === "income" ? null : "บัญชีธนาคารประจำวัน",
    destinationAccountId: type === "expense" ? null : detail.destinationAccountId,
    destinationAccountName: type === "expense" ? null : "เงินสด",
    categoryId: type === "transfer" || type === "adjustment" ? null : detail.categoryId,
    categoryName: type === "transfer" || type === "adjustment" ? null : type === "income" ? "เงินเดือน" : "อาหารและเดินทาง",
    note: index % 3 === 0 ? null : "รายการประจำวัน " + "รายละเอียด ".repeat(index % 12),
    occurredAt: `2026-10-${String(index % 28 + 1).padStart(2, "0")}T12:30:00${index % 2 === 0 ? "+07:00" : "Z"}`,
  };
  if (index >= 95) value.version = 0;
  return { name: `modeled detail ${index}`, value };
});
