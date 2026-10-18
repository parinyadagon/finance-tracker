export const requestId = "request-123";

const identity = { username: "ผู้ใช้", email: "not-an-email" };
export const validResponses = {
  "current-session": identity,
  "login-response": identity,
  "sign-up-response": identity,
  "sign-up-availability": { enabled: true },
  "csrf-response": { token: "_".repeat(43) },
  "health-response": { status: "ok" },
  "error-response": { code: "VALIDATION_ERROR", message: "private message", fieldErrors: { email: ["invalid"] }, requestId },
  "readiness-error": { code: "SERVICE_NOT_READY", message: "private message", fieldErrors: {}, requestId },
};

const invalidPrimitives = [null, true, false, 0, 1, "", "ok", [], {}];
export const jsonCases = Object.entries(validResponses).flatMap(([guard, valid]) => {
  const cases = [
    { guard, name: "valid", value: valid, accepted: true },
    { guard, name: "additional fields", value: { ...valid, privateField: { untouched: true } }, accepted: true },
    ...invalidPrimitives.map((value, index) => ({ guard, name: `invalid root ${index}`, value, accepted: false })),
  ];
  for (const field of Object.keys(valid)) {
    const missing = { ...valid };
    delete missing[field];
    cases.push({ guard, name: `missing ${field}`, value: missing, accepted: false });
    for (const [index, value] of invalidPrimitives.entries()) {
      let accepted = false;
      if (field === "username" || field === "email" || field === "message") accepted = typeof value === "string";
      if (field === "enabled") accepted = typeof value === "boolean";
      if (field === "status") accepted = value === "ok";
      if (field === "fieldErrors") accepted = value !== null && typeof value === "object" && (guard === "readiness-error" || !Array.isArray(value));
      cases.push({ guard, name: `${field} primitive ${index}`, value: { ...valid, [field]: value }, accepted });
    }
  }
  return cases;
});

for (const token of ["a".repeat(42), "a".repeat(44), "+".repeat(43), "/".repeat(43), "a".repeat(42) + "=", "a".repeat(43) + "\n"]) {
  jsonCases.push({ guard: "csrf-response", name: `invalid token ${JSON.stringify(token)}`, value: { token }, accepted: false });
}
for (const code of ["", "lowercase", "1ERROR", "ERROR-HYPHEN", "ERROR\n"]) {
  jsonCases.push({ guard: "error-response", name: `invalid code ${JSON.stringify(code)}`, value: { ...validResponses["error-response"], code }, accepted: false });
}
for (const fieldErrors of [[], ["invalid"], { email: null }, { email: "invalid" }, { email: [1] }, { email: ["valid", null] }]) {
  for (const guard of ["error-response", "readiness-error"]) {
    jsonCases.push({ guard, name: `field errors ${JSON.stringify(fieldErrors)}`, value: { ...validResponses[guard], fieldErrors }, accepted: guard === "readiness-error" });
  }
}

export function directCases() {
  const cases = [];
  for (const [guard, valid] of Object.entries(validResponses)) {
    const arrayAccepted = guard !== "error-response";
    cases.push(
      { guard, name: "assigned array", value: Object.assign([], valid), accepted: arrayAccepted },
      { guard, name: "inherited array fields", value: Object.setPrototypeOf([], valid), accepted: arrayAccepted },
      { guard, name: "inherited object fields", value: Object.create(valid), accepted: true },
      { guard, name: "null prototype", value: Object.assign(Object.create(null), valid), accepted: true },
      { guard, name: "frozen payload", value: Object.freeze({ ...valid }), accepted: true },
      { guard, name: "function with fields", value: Object.assign(() => {}, valid), accepted: false },
      { guard, name: "undefined root", value: undefined, accepted: false },
    );
    const getters = [];
    for (const [name, value] of Object.entries(valid)) {
      Object.defineProperty(getters, name, { configurable: false, get() { return this === getters ? value : undefined; } });
    }
    cases.push({ guard, name: "array getters retain receiver", value: getters, accepted: arrayAccepted });
  }
  const fieldMaps = [
    { name: "inherited invalid messages ignored", value: Object.create({ password: 123 }) },
    { name: "non-enumerable invalid messages ignored", value: Object.defineProperty({}, "password", { value: 123 }) },
    { name: "symbol messages ignored", value: { [Symbol("password")]: 123 } },
    { name: "sparse message array", value: { email: Array(3) } },
    { name: "null-prototype map", value: Object.assign(Object.create(null), { email: ["invalid"] }) },
    { name: "prototype-named own keys", value: JSON.parse('{"__proto__":["invalid"],"constructor":["invalid"]}') },
  ];
  for (const { name, value } of fieldMaps) {
    cases.push({ guard: "error-response", name, value: { ...validResponses["error-response"], fieldErrors: value }, accepted: true });
  }
  const inheritedMessages = Array(1);
  Object.setPrototypeOf(inheritedMessages, Object.assign(Object.create(Array.prototype), { 0: 123 }));
  cases.push({ guard: "error-response", name: "inherited invalid array item", value: { ...validResponses["error-response"], fieldErrors: { email: inheritedMessages } }, accepted: false });
  return cases;
}
