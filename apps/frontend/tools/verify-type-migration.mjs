import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const frontend = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const root = resolve(frontend, "../..");
const excluded = new Set([
  "apps/frontend/test/named-object-types.test.ts",
  "apps/frontend/tools/verify-type-migration.mjs",
]);
const governance = new Set(["apps/frontend/eslint.config.mjs"]);
const runtimeFile = /\.(?:[cm]?[jt]sx?)$/;

function git(...args) {
  return execFileSync("git", args, { cwd: root, encoding: "utf8", maxBuffer: 16 * 1024 * 1024 });
}

function emitted(source, fileName, options) {
  if (fileName.endsWith(".d.ts")) return "";
  const result = ts.transpileModule(source, {
    fileName,
    compilerOptions: {
      ...options,
      isolatedModules: true,
      noEmit: false,
      incremental: false,
      declaration: false,
      sourceMap: false,
      inlineSourceMap: false,
      removeComments: true,
    },
    reportDiagnostics: true,
  });
  const errors = result.diagnostics?.filter((item) => item.category === ts.DiagnosticCategory.Error) ?? [];
  assert.equal(errors.length, 0, ts.formatDiagnosticsWithColorAndContext(errors, {
    getCanonicalFileName: (name) => name,
    getCurrentDirectory: () => frontend,
    getNewLine: () => "\n",
  }));
  return ts.createPrinter({ removeComments: true, newLine: ts.NewLineKind.LineFeed }).printFile(
    ts.createSourceFile(fileName.replace(/\.[^.]+$/, ".js"), result.outputText, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS),
  );
}

function selfCheck(options) {
  const source = 'import { value } from "./value"; export const result: { value: string } = { value: "same" }; console.log(value);';
  const extracted = 'import { value } from "./value"; type Result = { value: string }; export const result: Result = { value: "same" }; console.log(value);';
  assert.equal(emitted(source, "probe.ts", options), emitted(extracted, "probe.ts", options));
  assert.notEqual(emitted(source, "probe.ts", options), emitted(source.replace('"same"', '"changed"'), "probe.ts", options));
  assert.notEqual(emitted(source, "probe.ts", options), emitted(source.replace('"./value"', '"./changed"'), "probe.ts", options));
  console.log("Self-check passed: extraction accepted; runtime literal/import mutations rejected.");
}

const args = process.argv.slice(2);
assert.equal(args.length, 2, "Usage: node tools/verify-type-migration.mjs --base <commit>");
assert.equal(args[0], "--base");
const base = git("rev-parse", "--verify", `${args[1]}^{commit}`).trim();
const configPath = resolve(frontend, "tsconfig.json");
const config = ts.readConfigFile(configPath, ts.sys.readFile);
assert.equal(config.error, undefined);
const parsed = ts.parseJsonConfigFileContent(config.config, ts.sys, frontend);
assert.equal(parsed.errors.length, 0);
selfCheck(parsed.options);

const baseline = git("ls-tree", "-r", "--name-only", base, "--", "apps/frontend").trim().split("\n");
const deleted = new Set(git("ls-files", "--deleted", "--", "apps/frontend").trim().split("\n"));
const current = git("ls-files", "--cached", "--others", "--exclude-standard", "--", "apps/frontend").trim().split("\n").filter((name) => !deleted.has(name));
const baselineRuntime = new Set(baseline.filter((name) => runtimeFile.test(name) && !excluded.has(name)));
const currentRuntime = new Set(current.filter((name) => runtimeFile.test(name) && !excluded.has(name)));
assert.deepEqual([...currentRuntime].sort(), [...baselineRuntime].sort(), "Runtime file inventory changed, including untracked files");
const protectedFiles = baseline.filter((name) => name.includes("/lib/api/generated/") || /\/tsconfig[^/]*\.json$/.test(name) || /\/(?:next-env\.d\.ts|pnpm-lock\.yaml)$/.test(name));
const currentProtected = current.filter((name) => name.includes("/lib/api/generated/") || /\/tsconfig[^/]*\.json$/.test(name) || /\/(?:next-env\.d\.ts|pnpm-lock\.yaml)$/.test(name));
assert.deepEqual(currentProtected.sort(), [...protectedFiles].sort(), "Generated/compiler file inventory changed");
for (const name of protectedFiles) assert.equal(git("hash-object", `--path=${name}`, name).trim(), git("rev-parse", `${base}:${name}`).trim(), `Generated/compiler input changed: ${name}`);
const oldPackage = JSON.parse(git("show", `${base}:apps/frontend/package.json`));
const newPackage = JSON.parse(readFileSync(resolve(frontend, "package.json"), "utf8"));
for (const key of ["dependencies", "devDependencies", "packageManager"]) assert.deepEqual(newPackage[key], oldPackage[key], `Compiler dependency input changed: ${key}`);

let compared = 0;
for (const name of baselineRuntime) {
  let before = git("show", `${base}:${name}`);
  const after = readFileSync(resolve(root, name), "utf8");
  if (before === after.replace(/\r\n/g, "\n")) continue;
  if (governance.has(name)) {
    console.log(`Governance change for source review: ${name}`);
    continue;
  }
  if (name === "apps/frontend/test/runtime-boundaries.test.ts") {
    const oldFile = ts.createSourceFile(name, before, ts.ScriptTarget.Latest, true);
    const newFile = ts.createSourceFile(name, after, ts.ScriptTarget.Latest, true);
    function strings(file) {
      const values = [];
      function walk(node) {
        if (ts.isStringLiteral(node)) values.push(node);
        ts.forEachChild(node, walk);
      }
      walk(file);
      return values;
    }
    const oldStrings = strings(oldFile);
    const newStrings = strings(newFile);
    assert.equal(oldStrings.length, newStrings.length, "Architecture probe string inventory changed");
    const rewrites = oldStrings.map((node, index) => [node, newStrings[index]]).filter(([oldNode, newNode]) => oldNode.text !== newNode.text);
    assert.equal(rewrites.length, 6, "Expected exactly six architecture probe string rewrites");
    for (const [oldNode, newNode] of rewrites.reverse()) {
      assert.equal(emitted(oldNode.text, "probe.tsx", parsed.options), emitted(newNode.text, "probe.tsx", parsed.options), "Architecture probe runtime changed");
      before = before.slice(0, oldNode.getStart(oldFile)) + newNode.getText(newFile) + before.slice(oldNode.end);
    }
    assert.equal(before, after.replace(/\r\n/g, "\n"), "Architecture test changed outside its six probe strings");
    console.log("Verified six architecture probe string rewrites preserve snippet JavaScript and surrounding test source.");
  }
  assert.match(name, /\.(?:ts|tsx|mts|cts)$/);
  assert.equal(emitted(after, name, parsed.options), emitted(before, name, parsed.options), `Emitted JavaScript changed: ${name}`);
  compared++;
}
console.log(`Compared complete canonical JavaScript for ${compared} changed TypeScript files against ${base}.`);
console.log(`Verified ${protectedFiles.length} generated/compiler files and ${baselineRuntime.size} runtime inventory entries.`);
console.log(`Parity exclusions: ${[...excluded].map((name) => relative(frontend, resolve(root, name))).join(", ")}`);
console.log("This source parity check complements typecheck/tests/build; it does not prove assignability or Next runtime behavior.");
