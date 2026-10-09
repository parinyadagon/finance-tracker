// @vitest-environment node
import { ESLint } from "eslint";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";

const eslint = new ESLint();
const featureRoot = path.resolve("features/accounts");

async function diagnostics(filePath: string, code: string) {
  const [result] = await eslint.lintText(code, { filePath });
  expect(result.messages.filter((message) => message.fatal)).toEqual([]);
  return result.messages.filter((message) => ["finance-boundaries/client-runtime", "no-restricted-imports", "finance-boundaries/dynamic-imports", "no-restricted-globals", "no-restricted-syntax"].includes(message.ruleId ?? ""));
}

async function fixture(sources: Record<string, string>, run: (directory: string) => Promise<void>, ownerRoot = featureRoot) {
  const directory = mkdtempSync(path.join(ownerRoot, "architecture-probe-"));
  try {
    for (const [name, code] of Object.entries(sources)) {
      const filename = path.join(directory, name);
      mkdirSync(path.dirname(filename), { recursive: true });
      writeFileSync(filename, code);
    }
    await run(directory);
  } finally {
    if (!directory.startsWith(ownerRoot + path.sep)) throw new Error("Fixture cleanup escaped fixture root");
    rmSync(directory, { recursive: true, force: true });
  }
}

describe("Resolved production runtime graph through the actual ESLint config", () => {
  beforeAll(async () => { await eslint.calculateConfigForFile("app/probe.tsx"); }, 30_000);

  it.each([
    ['import "next/headers";', "server dependency"],
    ['export { cookies } from "next/headers";', "server dependency"],
    ['void import("node:fs");', "server dependency"],
    ['import { readFile } from "fs";', "server dependency"],
    ['const target = "next/headers"; void import(target);', "Computed imports"],
    ['const fs = require("fs");', "CommonJS"],
    ['export const fs = module.require("node:fs");', "CommonJS"],
    ['const load = module.require; export const fs = load("node:fs");', "CommonJS"],
    ['export { value } from "@/features/accounts/./server.ts";', "server dependency"],
    ['export { value } from "@/lib/api/browser/../server";', "server dependency"],
    ['export {', "Cannot parse"],
    ['"use server"; "use client"; import "next/headers";', "both use client and use server"],
  ])("rejects a Client helper containing %s", async (helper, expected) => {
    await fixture({ "helper.ts": helper, "barrel.ts": 'export * from "./helper";' }, async (directory) => {
      const results = await diagnostics(path.join(directory, "probe.ts"), '"use client"; import "./barrel";');
      expect(results.some((message) => message.message.includes(expected))).toBe(true);
    });
  });

  it("covers production JavaScript helpers and literal dynamic imports", async () => {
    await fixture({ "helper.js": 'import "server-only";' }, async (directory) => {
      expect(await diagnostics(path.join(directory, "probe.js"), '"use client"; void import("./helper.js");')).not.toHaveLength(0);
    });
  });

  it("cannot use scope exclusions to hide runtime dependencies", async () => {
    await fixture({ "helper.test.js": 'import "node:fs";' }, async (directory) => {
      const results = await diagnostics(path.join(directory, "probe.ts"), '"use client"; import "./helper.test.js";');
      expect(results.some((message) => message.message.includes("excluded test"))).toBe(true);
    });
  });

  it("classifies node_modules by path segment, preserving first-party helpers", async () => {
    await fixture({ "node_modules_helpers/private.ts": 'import "next/headers";' }, async (directory) => {
      const alias = "@/" + path.relative(process.cwd(), path.join(directory, "node_modules_helpers/private")).split(path.sep).join("/");
      expect(await diagnostics(path.join(directory, "probe.ts"), `"use client"; import "${alias}";`)).not.toHaveLength(0);
      expect(await diagnostics("features/onboarding/probe.ts", `import "${alias}";`)).not.toHaveLength(0);
    });
  });

  it("traverses generated first-party runtime values while allowing DTO types", async () => {
    await fixture({ "helper.ts": 'export { cookies } from "next/headers";' }, async (directory) => {
      const alias = "@/" + path.relative(process.cwd(), path.join(directory, "helper")).split(path.sep).join("/");
      expect(await diagnostics("features/accounts/probe.ts", `"use client"; import "${alias}";`)).not.toHaveLength(0);
      expect(await diagnostics("features/accounts/probe.ts", '"use client"; import type { AccountSummaryResponse } from "@/lib/api/generated/ledger";')).toHaveLength(0);
    }, path.resolve("lib/api/generated"));
  });

  it("permits View callbacks named fetch passed through props or local scope", async () => {
    expect(await diagnostics("features/accounts/probe-view.tsx", 'type ViewProps = { fetch: () => void }; function View({ fetch }: ViewProps) { fetch(); }')).toHaveLength(0);
    expect(await diagnostics("features/accounts/probe-view.tsx", 'type ViewProps = { fetch: () => void }; function View(props: ViewProps) { props.fetch(); }')).toHaveLength(0);
    expect(await diagnostics("features/accounts/probe-view.tsx", 'function View() { const fetch = () => {}; fetch(); }')).toHaveLength(0);
  });

  it("permits property/type keys and local callbacks named require", async () => {
    expect(await diagnostics("features/accounts/probe.ts", 'export type Rule = { require: boolean }; export const requirements = { require: true };')).toHaveLength(0);
    expect(await diagnostics("features/accounts/probe.ts", 'export function local(require: () => void) { require(); }')).toHaveLength(0);
    expect(await diagnostics("features/accounts/probe.ts", 'export function callback(props: Record<string, () => void>) { props.require(); props.createRequire(); props.exports(); }')).toHaveLength(0);
    expect(await diagnostics("features/accounts/probe.ts", 'import type { Module } from "node:module"; type Loader = typeof import("node:module");')).toHaveLength(0);
  });

  it.each([
    'export type Props = { module: boolean }; export const props = { module: true };',
    'type ModuleLoader = { require: (name: string) => unknown }; export function local(module: ModuleLoader) { return module.require("node:fs"); }',
    'type CallbackProps = { module: () => void }; export function callback({ module }: CallbackProps) { module(); }',
    'type CallbackProps = { module: () => void }; export function callback(props: CallbackProps) { props.module(); }',
    'type ModuleLoader = { require: (name: string) => unknown }; export function local(module: ModuleLoader) { const { require: load } = module; return load("node:fs"); }',
    'export function local(module: () => void) { return { module }; }',
    'export function local({ module: load }: Record<string, () => void>) { load(); }',
    'export function local(props: Record<string, () => void>) { const { module: load } = props; load(); }',
    'export function local(globalThis: Record<string, () => void>) { const { module: load } = globalThis; load(); }',
    'export function local(props: Record<string, () => void>) { const { "module": load } = props; load(); }',
    'export function local(globalThis: Record<string, () => void>) { const { ["module"]: load } = globalThis; load(); }',
    'import type { Module as module } from "node:module"; export type Loader = module;',
  ])("permits bound module values and property/type keys: %s", async (code) => {
    expect(await diagnostics("features/accounts/probe.ts", code)).toHaveLength(0);
  });

  it.each([
    'export const fs = module.require("node:fs");',
    'const load = module.require; export const fs = load("node:fs");',
    'const loader = module; export const fs = loader.require("node:fs");',
    'const { require: load } = module; export const fs = load("node:fs");',
    'const loaders = { module }; export const fs = loaders.module.require("node:fs");',
  ])("rejects unbound CommonJS module capability %s", async (code) => {
    const results = await diagnostics("features/accounts/probe.ts", code);
    expect(results.some((message) => message.ruleId === "finance-boundaries/client-runtime" && message.message.includes("CommonJS"))).toBe(true);
  });

  it.each([
    'const { module: loader } = globalThis; export const fs = loader.require("node:fs");',
    'const { module: loader } = window; export const fs = loader.require("node:fs");',
    'const { module: loader } = self; export const fs = loader.require("node:fs");',
    'const { module } = globalThis; export const fs = module.require("node:fs");',
    'const { "module": loader } = globalThis; export const fs = loader.require("node:fs");',
    'const { ["module"]: loader } = globalThis; export const fs = loader.require("node:fs");',
    'const { require: load } = globalThis; export const fs = load("node:fs");',
    'const { exports: output } = globalThis; export const value = output;',
  ])("rejects CommonJS extraction from a canonical global object %s", async (code) => {
    const results = await diagnostics("features/accounts/probe.ts", code);
    expect(results.some((message) => message.ruleId === "finance-boundaries/client-runtime" && message.message.includes("CommonJS"))).toBe(true);
  });

  it.each([
    'const target = "./helper"; void import(target);',
    'import fs = require("node:fs");',
    'module.exports = {};',
    'exports["value"] = 1;',
    'const load = require; load("node:fs");',
    'globalThis["require"]("node:fs");',
    'window.require("node:fs");',
    'import { createRequire as load } from "node:module"; load(import.meta.url);',
    'import * as loader from "node:module"; loader.createRequire(import.meta.url);',
    'import loader from "module"; loader["createRequire"](import.meta.url);',
    'const { createRequire } = await import("node:module"); const load = createRequire(import.meta.url); load("node:fs");',
    'import * as modules from "node:module"; const factory = modules; factory.createRequire(import.meta.url);',
    'import "@/features/accounts/does-not-exist";',
  ])("fails closed on production bypass %s", async (code) => {
    expect(await diagnostics("features/accounts/probe.ts", code)).not.toHaveLength(0);
  });

  it("keeps structural ownership restrictions on type-only cross-feature imports", async () => {
    expect(await diagnostics("features/onboarding/probe.ts", 'import type { AccountFormInput } from "@/features/accounts/./schema";')).not.toHaveLength(0);
    expect(await diagnostics("features/onboarding/probe.ts", 'type Input = import("@/features/accounts/schema").AccountFormInput;')).not.toHaveLength(0);
    expect(await diagnostics("features/accounts/probe-view.tsx", 'type Input = import("@/features/accounts/schema").AccountFormInput;')).toHaveLength(0);
  });

  it.each([
    ['import type { cookies } from "next/headers"; export type { cookies };'],
    ['export { type cookies } from "next/headers";'],
    ['import { type cookies } from "next/headers"; export type { cookies };'],
    ['"use server"; import "next/headers"; export async function action() {}'],
    ['import { useState } from "react"; export const usePanel = () => useState(false);'],
  ])("allows erased types, Server Functions and presentation hooks: %s", async (helper) => {
    await fixture({ "helper.ts": helper }, async (directory) => {
      expect(await diagnostics(path.join(directory, "probe.ts"), '"use client"; import "./helper";')).toHaveLength(0);
    });
  });

  it("rejects a mixed type/value import while allowing a function-local directive", async () => {
    expect(await diagnostics("features/accounts/probe.ts", '"use client"; import { type A, cookies } from "next/headers";')).not.toHaveLength(0);
    expect(await diagnostics("features/accounts/probe.ts", 'import "next/headers"; function local() { "use client"; }')).toHaveLength(0);
  });

  it("allows existing Next local CSS and Node-based test/config files", async () => {
    expect(await diagnostics("app/probe.tsx", 'import "./globals.css";')).toHaveLength(0);
    expect(await diagnostics("features/accounts/probe.test.ts", 'const target = "fs"; require(target); void import(target);')).toHaveLength(0);
    expect(await diagnostics("test/probe.ts", 'const target = "fs"; require(target); void import(target);')).toHaveLength(0);
  });

  it("refreshes lintText overlays and disk dependencies in the same ESLint instance", async () => {
    await fixture({ "helper.ts": 'export const value = 1;' }, async (directory) => {
      const filename = path.join(directory, "probe.ts");
      const code = '"use client"; import "./helper";';
      expect(await diagnostics(filename, code)).toHaveLength(0);
      writeFileSync(path.join(directory, "helper.ts"), 'import "next/headers";');
      expect(await diagnostics(filename, code)).not.toHaveLength(0);
      expect(await diagnostics(filename, 'export const value = 1;')).toHaveLength(0);
      writeFileSync(path.join(directory, "helper.ts"), 'export const value = 1;');
      expect(await diagnostics(filename, code)).toHaveLength(0);
    });
  });

  it.each([
    'import "@/features/accounts/api/browser";',
    'import { useForm } from "react-hook-form";',
    'import "@/providers/authenticated-user-provider";',
    'window["fetch"]("/api/accounts");',
    '"use server"; export async function action() {}',
  ])("rejects View orchestration hidden behind a helper: %s", async (helper) => {
    await fixture({ "helper.ts": helper }, async (directory) => {
      expect(await diagnostics(path.join(directory, "probe-view.tsx"), 'import "./helper";')).not.toHaveLength(0);
    });
  });

  it("does not accept inline ESLint suppression of production boundaries", async () => {
    const [result] = await eslint.lintText('/* eslint-disable finance-boundaries/client-runtime */\n"use client"; import "next/headers";', { filePath: "features/accounts/probe.ts" });
    expect(result.messages.some((message) => message.ruleId === "finance-boundaries/client-runtime")).toBe(true);
  });
});
