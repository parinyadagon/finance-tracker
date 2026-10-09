// @vitest-environment node
import { ESLint } from "eslint";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";

type PolicyCase = { name: string; code: string };
type CLIResult = { status: number | null; results: ESLint.LintResult[]; stderr: string };

const eslint = new ESLint();
const marker = "/* anonymous */";
const policyMessage = "Name object types with a type alias or interface; extract nested shapes into named types.";
const negatives: PolicyCase[] = [
  { name: "props", code: 'export function View(props: /* anonymous */{ id: string }) { return props.id; }' },
  { name: "return signature", code: 'export function read(): /* anonymous */{ id: string } { return { id: "cash" }; }' },
  { name: "nested member", code: 'export type Props = { account: /* anonymous */{ id: string } };' },
  { name: "interface member", code: 'export interface Props { account: /* anonymous */{ id: string } }' },
  { name: "union branches", code: 'export type State = /* anonymous */{ kind: "ready" } | /* anonymous */{ kind: "failed" };' },
  { name: "intersection", code: 'export type State = string & /* anonymous */{ readonly brand: "State" };' },
  { name: "generic argument", code: 'export type Result = Promise</* anonymous */{ id: string }>;' },
  { name: "constraint", code: 'export type Identity<T extends /* anonymous */{ id: string }> = T;' },
  { name: "default", code: 'export type Identity<T = /* anonymous */{ id: string }> = T;' },
  { name: "conditional infer", code: 'export type Value<T> = T extends /* anonymous */{ value: infer V } ? V : never;' },
  { name: "nested mapped", code: 'export type Fields<T> = Partial</* anonymous */{ readonly [K in keyof T]?: T[K] }>;' },
  { name: "mapped value", code: 'export type Fields<T> = { [K in keyof T]: /* anonymous */{ value: T[K] } };' },
  { name: "cast", code: 'export const value = {} as /* anonymous */{ id: string };' },
  { name: "satisfies", code: 'export const value = { id: "cash" } satisfies /* anonymous */{ id: string };' },
  { name: "ambient namespace", code: 'export declare namespace Contracts { function read(): /* anonymous */{ id: string }; }' },
  { name: "overload", code: 'export function read(value: string): /* anonymous */{ id: string }; export function read(value: string) { return { id: value }; }' },
  { name: "multiline", code: 'export type Props = {\n account: /* anonymous */{ id: string };\n};' },
];
const positives: PolicyCase[] = [
  { name: "named alias", code: 'export type Account = { readonly id: string; name?: string };' },
  { name: "interface", code: 'export interface Account { id: string }' },
  { name: "inferred object", code: 'export const account = { id: "cash", nested: { name: "Cash" } };' },
  { name: "named nested shape", code: 'type Account = { id: string }; export type Props = { account: Account };' },
  { name: "named mapped", code: 'export type Fields<T> = { readonly [K in keyof T as K]?: T[K] };' },
  { name: "named conditional infer", code: 'type ValueShape<V> = { value: V }; export type Value<T> = T extends ValueShape<infer V> ? V : never;' },
  { name: "parenthesized alias", code: 'export type Account = ({ id: string });' },
  { name: "ambient namespace", code: 'export declare namespace Contracts { type Account = { id: string }; function read(): Account; }' },
  { name: "overload adjacency", code: 'type Account = { id: string }; export function read(value: string): Account; export function read(value: string) { return { id: value }; }' },
];

function policyMessages(result: ESLint.LintResult) {
  expect(result.messages.filter((message) => message.fatal)).toEqual([]);
  expect(result.messages.some((message) => /ignored|no matching configuration/i.test(message.message))).toBe(false);
  return result.messages.filter((message) => message.ruleId === "no-restricted-syntax");
}

function expectedPositions(code: string) {
  return [...code.matchAll(/\/\* anonymous \*\//g)].map((match) => {
    const offset = match.index + marker.length;
    const preceding = code.slice(0, offset);
    return { line: preceding.split("\n").length, column: offset - preceding.lastIndexOf("\n") };
  });
}

function assertRejected(result: ESLint.LintResult, code: string) {
  const messages = policyMessages(result);
  expect(messages.map(({ line, column }) => ({ line, column }))).toEqual(expectedPositions(code));
  expect(messages.map(({ message }) => message)).toEqual(expectedPositions(code).map(() => policyMessage));
}

function cli(filePath: string, code: string): CLIResult {
  const result = spawnSync(process.execPath, [resolve("node_modules/eslint/bin/eslint.js"), "--stdin", "--stdin-filename", filePath, "--format", "json", "--max-warnings", "0"], { input: code, encoding: "utf8", timeout: 30_000 });
  expect(result.error).toBeUndefined();
  expect(result.signal).toBeNull();
  return { status: result.status, results: JSON.parse(result.stdout), stderr: result.stderr };
}

beforeAll(async () => {
  await eslint.calculateConfigForFile("test/named-types-probe.ts");
}, 30_000);

describe("named object types through the actual ESLint config", () => {
  it.each(positives)("allows $name", async ({ code }) => {
    const [result] = await eslint.lintText(code, { filePath: "test/named-types-probe.ts" });
    expect(policyMessages(result)).toEqual([]);
  });
  it.each(negatives)("rejects $name at the anonymous shape", async ({ code }) => {
    const [result] = await eslint.lintText(code, { filePath: "test/named-types-probe.ts" });
    assertRejected(result, code);
  });
  it("rejects inline suppression", async () => {
    const code = `/* eslint-disable no-restricted-syntax */\n${negatives[0].code}`;
    const [result] = await eslint.lintText(code, { filePath: "test/named-types-probe.ts" });
    assertRejected(result, code);
  });
  it("negative assertions fail when the actual rule is disabled", async () => {
    const disabled = new ESLint({ overrideConfig: { rules: { "no-restricted-syntax": "off" } } });
    const [result] = await disabled.lintText(negatives[0].code, { filePath: "test/named-types-probe.ts" });
    expect(() => assertRejected(result, negatives[0].code)).toThrow();
  });
});

describe("zero-warning ESLint CLI", () => {
  it("discovers all TypeScript extensions through a real directory scan", () => {
    const fixtureRoot = resolve("test");
    const directory = mkdtempSync(join(fixtureRoot, "named-types-files-"));
    try {
      const extensions = ["ts", "tsx", "mts", "cts"];
      for (const extension of extensions) {
        writeFileSync(join(directory, `accepted.${extension}`), positives[0].code);
        writeFileSync(join(directory, `rejected.${extension}`), negatives[2].code);
      }
      const result = spawnSync(process.execPath, [resolve("node_modules/eslint/bin/eslint.js"), directory, "--format", "json", "--max-warnings", "0"], { encoding: "utf8", timeout: 30_000 });
      expect(result.error).toBeUndefined();
      expect(result.signal).toBeNull();
      expect(result.status, result.stderr).toBe(1);
      const results: ESLint.LintResult[] = JSON.parse(result.stdout);
      expect(results.map((entry) => basename(entry.filePath)).sort()).toEqual(extensions.flatMap((extension) => [`accepted.${extension}`, `rejected.${extension}`]).sort());
      for (const entry of results) {
        if (basename(entry.filePath).startsWith("rejected.")) assertRejected(entry, negatives[2].code);
        else expect(entry.messages).toEqual([]);
      }
    } finally {
      expect(dirname(directory)).toBe(fixtureRoot);
      rmSync(directory, { recursive: true, force: true });
    }
  }, 30_000);
  it.each(["ts", "tsx", "mts", "cts", "d.ts"])("checks positive and negative %s files", (extension) => {
    const filePath = `test/nested/named-types-probe.${extension}`;
    const valid = extension === "tsx" ? `${positives[0].code} export const View = () => <div />;` : positives[0].code;
    const accepted = cli(filePath, valid);
    expect(accepted.status, accepted.stderr).toBe(0);
    expect(policyMessages(accepted.results[0])).toEqual([]);
    const rejected = cli(filePath, negatives[2].code);
    expect(rejected.status, rejected.stderr).toBe(1);
    assertRejected(rejected.results[0], negatives[2].code);
  }, 30_000);
  it.each(negatives)("rejects $name through the real CLI", ({ code }) => {
    const result = cli("test/named-types-probe.ts", code);
    expect(result.status, result.stderr).toBe(1);
    assertRejected(result.results[0], code);
  }, 30_000);
  it("keeps generated ownership checks while exempting generated syntax", () => {
    const generated = cli("lib/api/generated/named-types-probe.ts", negatives[2].code);
    expect(generated.status, generated.stderr).toBe(0);
    expect(policyMessages(generated.results[0])).toEqual([]);
    const dependency = cli("lib/api/generated/named-types-probe.ts", `import "@/lib/api/browser";\n${negatives[2].code}`);
    expect(dependency.status, dependency.stderr).toBe(1);
    expect(policyMessages(dependency.results[0])).toEqual([]);
    expect(dependency.results[0].messages.some((message) => message.ruleId === "no-restricted-imports")).toBe(true);
  }, 30_000);
});
