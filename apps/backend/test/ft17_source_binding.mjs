import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

export function sourceBinding(root, productionOnly = false) {
  const inventory = spawnSync("git", ["ls-files", "-z"], { cwd: root, encoding: "utf8" });
  if (inventory.status !== 0) throw new Error("source inventory failed");
  const files = inventory.stdout.split("\0").filter(Boolean).filter((path) => !productionOnly || (
    /^(apps\/(backend|frontend)\/|infra\/(compose.yaml|Caddyfile))/.test(path) &&
    !/(?:^|\/)(?:test|test-results|docs|\.audit)(?:\/|$)|(?:_test\.go|\.test\.[cm]?[jt]sx?|\.spec\.tsx?|README\.md|AGENTS\.md)$/.test(path)
  )).sort();
  const hash = createHash("sha256");
  for (const path of files) hash.update(path).update("\0").update(readFileSync(resolve(root, path))).update("\0");
  return hash.digest("hex");
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.length !== 4 || !["--production", "--all"].includes(process.argv[2])) throw new Error("usage: ft17_source_binding.mjs --production|--all <root>");
  process.stdout.write(sourceBinding(resolve(process.argv[3]), process.argv[2] === "--production"));
}
