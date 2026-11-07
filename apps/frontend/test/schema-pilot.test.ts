// @vitest-environment node
import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join, resolve, sep } from "node:path";
import { createRequire } from "node:module";
import { runInNewContext } from "node:vm";
import standalone from "ajv/dist/standalone/index.js";
import ts from "typescript";
import { isTransactionDetail, safeTransactionDetail } from "@/lib/api/transaction";
import { isTransactionDetail as isTransactionDetailBaseline } from "@/test/fixtures/transaction-detail-baseline";
import { isRecentTransactionList, isTransactionFilterOptions } from "@/features/transactions/api/contract";
import { readAPIError } from "@/lib/api/error";
import { detail, directFixtures, jsonFixtures, timestamps } from "@/tools/schema-pilot-fixtures.mjs";
import { createCompiler } from "@/tools/schema-pilot-compiler.mjs";

type StandaloneModule = { exports: unknown };

describe("generated TransactionDetail production compatibility", () => {
  it("pins the independent original Git blob after LF normalization", () => {
    const source = readFileSync(resolve("test/fixtures/transaction-detail-baseline.ts"), "utf8").replaceAll("\r\n", "\n");
    const bytes = Buffer.from(source);
    const hash = createHash("sha1").update(Buffer.from(`blob ${bytes.length}\0`)).update(bytes).digest("hex");
    expect(hash).toBe("90c1a4cee9f6f540b10060b7688b944f718458a9");
  });
  it.each([...jsonFixtures, ...directFixtures()])("preserves original guard with explicit Transfer reference deltas: $name", ({ name, value }) => {
    if (name === "transfer null references" || name === "transfer all references") {
      expect(isTransactionDetailBaseline(value)).toBe(true);
      expect(isTransactionDetail(value)).toBe(false);
      return;
    }
    expect(isTransactionDetail(value)).toBe(isTransactionDetailBaseline(value));
  });
  it.each(jsonFixtures)("does not mutate input: $name", ({ value }) => {
    const before = JSON.stringify(value);
    isTransactionDetail(value);
    expect(JSON.stringify(value)).toBe(before);
  });
  it("retains exact decimal strings and extras; safe projection remains the original boundary", () => {
    const value = { ...detail, amountMinor: "99999999999999", privateField: "secret" };
    expect(isTransactionDetail(value)).toBe(true);
    expect(value.amountMinor).toBe("99999999999999");
    expect(value.privateField).toBe("secret");
    const projected = safeTransactionDetail(value);
    expect(projected).toEqual({ ...detail, amountMinor: "99999999999999" });
    expect(projected).not.toBe(value);
    expect(projected).not.toHaveProperty("privateField");
    expect(value).toEqual({ ...detail, amountMinor: "99999999999999", privateField: "secret" });
  });
  it("keeps a valid error envelope when its conflict snapshot is malformed", async () => {
    const response = new Response(JSON.stringify({ code: "RESOURCE_CONFLICT", message: "conflict", fieldErrors: {}, requestId: "probe", currentVersion: 1, currentTransaction: { ...detail, version: [] } }), { status: 409, headers: { "Content-Type": "application/json", "X-Request-ID": "probe" } });
    const error = await readAPIError(response);
    expect(error.kind).toBe("http");
    expect(error).not.toHaveProperty("currentTransaction", expect.anything());
  });
  it.each(directFixtures())("does not mutate direct JavaScript values: $name", ({ value }) => {
    if (value !== null && typeof value === "object") {
      const before = Object.getOwnPropertyDescriptors(value);
      const prototype = Object.getPrototypeOf(value);
      isTransactionDetail(value);
      expect(Object.getOwnPropertyDescriptors(value)).toEqual(before);
      expect(Object.getPrototypeOf(value)).toBe(prototype);
    }
  });
  it("retains a valid conflict snapshot while filtering additional fields", async () => {
    const snapshot = { ...detail, privateField: "secret" };
    const response = new Response(JSON.stringify({ code: "RESOURCE_CONFLICT", message: "conflict", fieldErrors: {}, requestId: "probe", currentVersion: 1, currentTransaction: snapshot }), { status: 409, headers: { "Content-Type": "application/json", "X-Request-ID": "probe" } });
    const error = await readAPIError(response);
    expect(error.kind).toBe("http");
    if (error.kind !== "http") throw new Error("valid conflict envelope lost");
    expect(error.currentTransaction).toEqual(detail);
    expect(error.currentTransaction).not.toHaveProperty("privateField");
  });
  it("keeps Summary and filter endpoint acceptance separate from Detail", () => {
    const summary = { ...detail, id: "opaque-id", destinationAccountId: "opaque-account", amountMinor: "-10", version: Number.MAX_SAFE_INTEGER };
    expect(isRecentTransactionList([summary])).toBe(true);
    expect(isTransactionDetail(summary)).toBe(false);
    const option = { id: "opaque-option", name: "Cash", archived: false };
    expect(isTransactionFilterOptions({ accounts: [{ ...option, type: "cash" }], categories: [{ ...option, type: "income" }] })).toBe(true);
    expect(isTransactionFilterOptions({ accounts: [{ ...option, type: "income" }], categories: [{ ...option, type: "cash" }] })).toBe(false);
  });
  it("exercises pinned ajv-formats date-time separately and records calendar normalization debt", () => {
    const standard = createCompiler().compile({ type: "string", format: "date-time" });
    expect(standard("2026-10-10T12:00:00+07:00")).toBe(true);
    expect(standard("2026-02-30T12:00:00Z")).toBe(false);
    expect(isTransactionDetail({ ...detail, occurredAt: "2026-02-30T12:00:00Z" })).toBe(true);
    const differences = timestamps.filter((occurredAt) => standard(occurredAt) !== isTransactionDetail({ ...detail, occurredAt }));
    expect(differences).toContain("2025-02-29T12:00:00Z");
    expect(differences).toContain("2026-10-10t12:00:00z");
  });
  it("runs actual ajv-formats standalone output with the pinned alias dependency", () => {
    const ajv = createCompiler();
    ajv.opts.code.esm = false;
    const validate = ajv.compile({ type: "string", format: "date-time" });
    const source = standalone(ajv, validate);
    expect(source).toContain('require("schema-ajv-formats/dist/formats")');
    const standaloneModule: StandaloneModule = { exports: {} };
    runInNewContext(source, { module: standaloneModule, exports: standaloneModule.exports, require: createRequire(resolve("package.json")) });
    if (typeof standaloneModule.exports !== "function") throw new Error("standalone format validator missing");
    for (const instant of timestamps) expect(standaloneModule.exports(instant)).toBe(validate(instant));
  });
  it("compiles native every traversal while validating each present nested array item", () => {
    const ajv = createCompiler();
    ajv.opts.code.esm = false;
    const validate = ajv.compile({ type: "array", "x-ecmascript-array-every": {
      type: "object", required: ["id"], properties: { id: { type: "string", not: { const: "" } } },
    } });
    const source = standalone(ajv, validate);
    expect(source).not.toMatch(/\brequire\s*\(|\bimport\s|\bnew Function\b|\beval\s*\(/);
    const standaloneModule: StandaloneModule = { exports: {} };
    runInNewContext(source, { module: standaloneModule, exports: standaloneModule.exports });
    if (typeof standaloneModule.exports !== "function") throw new Error("standalone every validator missing");
    const hole = new Array(1);
    const inherited = new Array(1);
    Object.setPrototypeOf(inherited, Object.assign(Object.create(Array.prototype), { 0: { id: "inherited" } }));
    const malformedInherited = new Array(1);
    Object.setPrototypeOf(malformedInherited, Object.assign(Object.create(Array.prototype), { 0: { id: 1 } }));
    for (const [value, expected] of [[hole, true], [inherited, true], [malformedInherited, false], [[{ id: "valid" }, {}], false], [[undefined], false]] as const) {
      expect(validate(value)).toBe(expected);
      expect(standaloneModule.exports(value)).toBe(expected);
    }
    expect(() => ajv.compile({ type: "array", "x-ecmascript-array-every": { type: "misspelled" } })).toThrow();
  });
  it("has a dependency-free emitted browser module without dynamic compilation", () => {
    const output = readFileSync(resolve("lib/api/generated/validators/transaction-detail.mjs"), "utf8");
    expect(output).toContain("Number.isFinite(Date.parse(");
    expect(output).not.toMatch(/\brequire\s*\(|\bimport\s|\bnew Function\b|\beval\s*\(/);
  });
  it("limits generated validator imports to their public response boundaries", () => {
    const owner = resolve("lib/api/transaction.ts");
    const generatedDirectory = resolve("lib/api/generated/validators");
    const entries: [string, string][] = [
      [resolve(generatedDirectory, "transaction-detail.mjs"), owner],
      [resolve(generatedDirectory, "account-summary.mjs"), resolve("lib/api/account.ts")],
      ...["managed-account", "managed-accounts", "managed-account-snapshot"].map((name): [string, string] => [resolve(generatedDirectory, `${name}.mjs`), resolve("lib/api/account.ts")]),
      [resolve(generatedDirectory, "managed-account-conflict.mjs"), resolve("lib/api/error.ts")],
      ...["managed-category", "managed-categories", "managed-category-snapshot"].map((name): [string, string] => [resolve(generatedDirectory, `${name}.mjs`), resolve("lib/api/category.ts")]),
      [resolve(generatedDirectory, "managed-category-conflict.mjs"), resolve("lib/api/error.ts")],
      ...["income-response", "expense-response", "transfer-response", "income-category", "expense-category", "transaction-summary", "transaction-page", "transaction-filter-options", "transaction-form-preferences"].map((name): [string, string] => [resolve(generatedDirectory, `${name}.mjs`), resolve("features/transactions/api/contract.ts")]),
      [resolve(generatedDirectory, "delete-transaction.mjs"), resolve("features/transactions/api/lifecycle.ts")],
      [resolve(generatedDirectory, "reconciliation-created.mjs"), resolve("features/transactions/reconciliation/api.ts")],
      [resolve(generatedDirectory, "reconciliation-no-op.mjs"), resolve("features/transactions/reconciliation/api.ts")],
      [resolve(generatedDirectory, "current-session.mjs"), resolve("features/auth/api/server.ts")],
      [resolve(generatedDirectory, "sign-up-availability.mjs"), resolve("features/auth/api/server.ts")],
      [resolve(generatedDirectory, "sign-up-availability.mjs"), resolve("features/auth/signup/api.ts")],
      [resolve(generatedDirectory, "sign-up-response.mjs"), resolve("features/auth/signup/api.ts")],
      [resolve(generatedDirectory, "login-response.mjs"), resolve("features/auth/login/api.ts")],
      [resolve(generatedDirectory, "csrf-response.mjs"), resolve("lib/api/browser.ts")],
      [resolve(generatedDirectory, "health-response.mjs"), resolve("lib/api/health.ts")],
      [resolve(generatedDirectory, "readiness-error.mjs"), resolve("lib/api/health.ts")],
      [resolve(generatedDirectory, "error-response.mjs"), resolve("lib/api/error.ts")],
    ];
    const imports: string[] = [];
    function inspect(directory: string) {
      for (const entry of readdirSync(directory, { withFileTypes: true })) {
        const path = join(directory, entry.name);
        if (path.includes(join("api", "generated"))) continue;
        if (entry.isDirectory()) inspect(path);
        else if (/\.(ts|tsx|js|mjs)$/.test(path)) {
          const source = ts.createSourceFile(path, readFileSync(path, "utf8"), ts.ScriptTarget.Latest, true);
          function visit(node: ts.Node) {
            const specifier = (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) ? node.moduleSpecifier :
              ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword ? node.arguments[0] : undefined;
            if (specifier && ts.isStringLiteralLike(specifier)) {
              const target = resolve(specifier.text.startsWith("@/") ? specifier.text.slice(2) : join(dirname(path), specifier.text));
              expect(target, path).not.toMatch(/auth-platform-baseline|transaction-detail-baseline|schema-pilot[\\/]transaction-detail|schema-pilot-compiler/);
              if (target.startsWith(generatedDirectory + sep)) {
                expect(entries.some(([validator, owner]) => validator === target && owner === path), target).toBe(true);
                imports.push(path);
              }
            }
            ts.forEachChild(node, visit);
          }
          visit(source);
        }
      }
    }
    for (const directory of ["app", "features", "providers", "components", "lib"]) inspect(resolve(directory));
    expect(imports.sort()).toEqual(entries.map(([, owner]) => owner).sort());
    expect(readFileSync(owner, "utf8")).not.toMatch(/\bas\s+Record|item\.(?:amountMinor|occurredAt|version)/);
  });
});
