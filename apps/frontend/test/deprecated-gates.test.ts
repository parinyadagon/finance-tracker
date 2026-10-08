// @vitest-environment node
import { ESLint } from "eslint";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { deprecatedPackages } from "@/tools/check-deprecated-packages.mjs";

const directory = mkdtempSync(resolve("test/deprecated-probes-"));
const eslint = new ESLint({ overrideConfigFile: "eslint.deprecated.config.mjs" });
let results: Awaited<ReturnType<ESLint["lintFiles"]>> = [];
const api = `
/** @deprecated use modern */
export function legacy() {}
export function modern() {}
export class Service {
  /** @deprecated use run */
  old() {}
  run() {}
  /** @deprecated use current */
  oldField = 1;
  current = 1;
}
/** @deprecated use NewType */
export type OldType = string;
export type NewType = string;
/** @deprecated pass a number */
export function overloaded(value: string): string;
export function overloaded(value: number): number;
export function overloaded(value: string | number) { return value; }
`;
const cases = [
  { name: "import alias", extension: "ts", code: 'import { legacy as alias } from "./api"; alias();', rejected: true },
  { name: "method", extension: "ts", code: 'import { Service } from "./api"; new Service().old();', rejected: true },
  { name: "field", extension: "ts", code: 'import { Service } from "./api"; new Service().oldField;', rejected: true },
  { name: "type", extension: "ts", code: 'import type { OldType } from "./api"; const value: OldType = "";', rejected: true },
  { name: "deprecated overload", extension: "ts", code: 'import { overloaded } from "./api"; overloaded("old");', rejected: true },
  { name: "modern overload", extension: "ts", code: 'import { overloaded } from "./api"; overloaded(1);', rejected: false },
  { name: "JS alias", extension: "js", code: 'import { legacy as alias } from "./api"; alias();', rejected: true },
  { name: "JSX", extension: "jsx", code: 'import { legacy } from "./api"; legacy(); export const view = <div />;', rejected: true },
  { name: "MTS", extension: "mts", code: 'import { legacy } from "./api"; legacy();', rejected: true },
  { name: "CTS", extension: "cts", code: 'import { legacy } from "./api"; legacy();', rejected: true },
  { name: "MJS", extension: "mjs", code: 'import { legacy } from "./api"; legacy();', rejected: true },
  { name: "CJS annotated function", extension: "cjs", code: '/** @deprecated use modern */\nfunction legacy() {}\nlegacy();', rejected: true },
  { name: "replacement", extension: "ts", code: 'import { modern, Service } from "./api"; modern(); new Service().run(); new Service().current;', rejected: false },
  { name: "name shadow", extension: "ts", code: 'import { legacy } from "./api"; function local(legacy: () => void) { legacy(); }', rejected: false },
  { name: "inline suppression", extension: "ts", code: '/* eslint-disable @typescript-eslint/no-deprecated */\nimport { legacy } from "./api"; legacy();', rejected: true },
];

beforeAll(async () => {
  writeFileSync(join(directory, "api.ts"), api);
  for (const [index, probe] of cases.entries()) writeFileSync(join(directory, `${index}.${probe.extension}`), probe.code);
  results = await eslint.lintFiles(cases.map((probe, index) => join(directory, `${index}.${probe.extension}`)));
}, 30_000);
afterAll(() => rmSync(directory, { recursive: true, force: true }));

describe("upstream typed deprecation rule on actual project files", () => {
  it.each(cases.map((probe, index) => ({ ...probe, index })))("$name", ({ index, extension, rejected }) => {
    const result = results.find((item) => item.filePath === join(directory, `${index}.${extension}`));
    expect(result).toBeDefined();
    if (!result) throw new Error("Missing probe result");
    expect(result.messages.filter((message) => message.fatal)).toEqual([]);
    expect(result.messages.some((message) => message.ruleId === "@typescript-eslint/no-deprecated")).toBe(rejected);
  });
  it("fails the actual CLI", () => {
    const result = spawnSync(process.execPath, [resolve("node_modules/eslint/bin/eslint.js"), "--config", "eslint.deprecated.config.mjs", "--max-warnings", "0", join(directory, "0.ts")], { encoding: "utf8" });
    expect(result.status).toBe(1);
    expect(result.stdout).toContain("@typescript-eslint/no-deprecated");
  }, 30_000);
});

describe("lockfile package deprecation metadata", () => {
  const reason = "This version is no longer supported. Please see https://eslint.org/version-support for other options.";
  it("allows modern packages", () => expect(deprecatedPackages("lockfileVersion: '9.0'\npackages:\n  modern@1.0.0: {}\n")).toEqual([]));
  it("rejects an unmaintained library", () => expect(deprecatedPackages("lockfileVersion: '9.0'\npackages:\n  old@1.0.0:\n    deprecated: unmaintained\n")[0].exception).toBeNull());
  it("retains the visible exact ESLint exception", () => expect(deprecatedPackages(`lockfileVersion: '9.0'\npackages:\n  eslint@9.39.5:\n    deprecated: ${reason}\n`)[0].exception).toContain("does not support ESLint 10"));
  it("rejects changed exception versions", () => expect(deprecatedPackages(`lockfileVersion: '9.0'\npackages:\n  eslint@9.39.6:\n    deprecated: ${reason}\n`)[0].exception).toBeNull());
  it("rejects changed exception reasons", () => expect(deprecatedPackages("lockfileVersion: '9.0'\npackages:\n  eslint@9.39.5:\n    deprecated: different\n")[0].exception).toBeNull());
  it.each(["[invalid", "packages: []", "lockfileVersion: '9.0'\npackages:\n  old@1:\n    deprecated: true\n"])("fails closed on malformed metadata: %s", (source) => expect(() => deprecatedPackages(source)).toThrow());
});
