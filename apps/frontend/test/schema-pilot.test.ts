// @vitest-environment node
import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { createRequire } from "node:module";
import { runInNewContext } from "node:vm";
import standalone from "ajv/dist/standalone/index.js";
import { isTransactionDetail, safeTransactionDetail } from "@/lib/api/transaction";
import { isTransactionDetailPilot } from "@/lib/api/schema-pilot/transaction-detail";
import { isRecentTransactionList, isTransactionFilterOptions } from "@/features/transactions/api/contract";
import { readAPIError } from "@/lib/api/error";
import { detail, directFixtures, jsonFixtures, timestamps } from "@/tools/schema-pilot-fixtures.mjs";
import { createCompiler } from "@/tools/schema-pilot-compiler.mjs";

type StandaloneModule = { exports: unknown };

describe("generated TransactionDetail compatibility pilot", () => {
  it.each([...jsonFixtures, ...directFixtures()])("matches original guard: $name", ({ value }) => {
    expect(isTransactionDetailPilot(value)).toBe(isTransactionDetail(value));
  });
  it.each(jsonFixtures)("does not mutate input: $name", ({ value }) => {
    const before = JSON.stringify(value);
    isTransactionDetailPilot(value);
    expect(JSON.stringify(value)).toBe(before);
  });
  it("retains exact decimal strings and extras; safe projection remains the original boundary", () => {
    const value = { ...detail, amountMinor: "99999999999999", privateField: "secret" };
    expect(isTransactionDetailPilot(value)).toBe(true);
    expect(value.amountMinor).toBe("99999999999999");
    expect(value.privateField).toBe("secret");
    expect(safeTransactionDetail(value)).not.toHaveProperty("privateField");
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
      isTransactionDetailPilot(value);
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
    expect(isTransactionDetailPilot(summary)).toBe(false);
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
  it("has a dependency-free emitted browser module without dynamic compilation", () => {
    const output = readFileSync(resolve("lib/api/generated/validators/transaction-detail.mjs"), "utf8");
    expect(output).toContain("Number.isFinite(Date.parse(");
    expect(output).not.toMatch(/\brequire\s*\(|\bimport\s|\bnew Function\b|\beval\s*\(/);
  });
  it("keeps Detail in the pilot and allows the Account validator only through the shared boundary", () => {
    function inspect(directory: string) {
      for (const entry of readdirSync(directory, { withFileTypes: true })) {
        const path = join(directory, entry.name);
        if (path.includes("schema-pilot") || path.includes(join("api", "generated"))) continue;
        if (entry.isDirectory()) inspect(path);
        else if (/\.(ts|tsx|js|mjs)$/.test(path)) {
          const source = readFileSync(path, "utf8");
          expect(source, path).not.toMatch(/(?:from\s*|import\s*\()["'][^"']*schema-pilot/);
          for (const imported of source.matchAll(/(?:from\s*|import\s*\()["']([^"']*generated\/validators[^"']*)["']/g)) {
            expect(path).toBe(resolve("lib/api/account.ts"));
            expect(imported[1], path).toBe("@/lib/api/generated/validators/account-summary.mjs");
          }
        }
      }
    }
    for (const directory of ["app", "features", "providers", "components", "lib"]) inspect(resolve(directory));
  });
});
