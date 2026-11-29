import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
const run = (command, args, input) => {
  const result = spawnSync(command, args, { cwd: root, input, encoding: "utf8", timeout: 30_000 });
  if (result.error || result.status !== 0) throw new Error(`FT19B ${command} observation failed`);
  return result.stdout.trim();
};
const canonical = (path) => resolve(path).replaceAll("\\", "/").toLowerCase();
function sourceBinding() {
  const files = run("git", ["ls-files", "--cached", "--others", "--exclude-standard", "apps/backend", "apps/frontend", "infra"])
    .split(/\r?\n/).filter((name) => name && !/(?:^|\/)(?:test|tests|test-results|playwright-report|tools)(?:\/|$)|(?:\.test\.|_test\.go$)|\.md$/i.test(name));
  const hash = createHash("sha256");
  for (const file of [...new Set(files)].sort()) {
    const bytes = readFileSync(resolve(root, file));
    const contents = /\.(?:ts|tsx|js|mjs|cjs|json|go|mod|sum|yaml|yml|css|sh|txt)$/.test(file) ? bytes.toString("utf8").replaceAll("\r\n", "\n") : bytes;
    hash.update(file).update("\0").update(contents).update("\0");
  }
  return hash.digest("hex");
}
const args = process.argv.slice(2);
const namespaceIndex = args.indexOf("--namespace");
const namespace = namespaceIndex < 0 ? "FT19B" : args[namespaceIndex + 1];
if (!["FT19B", "FT19C"].includes(namespace)) throw new Error("Unsupported Category proof namespace");
const argument = (name) => { const index = args.indexOf(name); if (index < 0 || !args[index + 1]) throw new Error(`FT19B requires ${name}`); return resolve(args[index + 1]); };
const output = argument("--output");
const sourceCommit = run("git", ["rev-parse", "HEAD"]), productionInputHash = sourceBinding();
let result;
if (args.includes("--capture")) {
  result = { namespace, runtimeRoot: root, sourceCommit, productionInputHash, capturedAt: new Date().toISOString() };
} else {
  const before = JSON.parse(readFileSync(argument("--before"), "utf8"));
  if (before.namespace !== namespace || canonical(before.runtimeRoot) !== canonical(root) || before.productionInputHash !== productionInputHash) throw new Error(`${namespace} production inputs changed across Preview build`);
  const project = "finance-tracker-backend", configFile = resolve(root, "infra/compose.yaml"), services = [];
  for (const service of ["postgres-preview", "api-preview", "web-preview", "caddy"]) {
    const container = run("docker", ["ps", "--filter", `label=com.docker.compose.project=${project}`, "--filter", `label=com.docker.compose.service=${service}`, "--format", "{{.ID}}"]);
    if (!/^[0-9a-f]{12}$/.test(container)) throw new Error("FT19B requires one running owned service");
    const labels = JSON.parse(run("docker", ["inspect", "--format", "{{json .Config.Labels}}", container]));
    if (canonical(labels["com.docker.compose.project.working_dir"]) !== canonical(resolve(root, "infra")) || canonical(labels["com.docker.compose.project.config_files"]) !== canonical(configFile)) throw new Error("FT19B Compose ownership mismatch");
    const image = run("docker", ["inspect", "--format", "{{.Image}}", container]);
    const created = run("docker", ["image", "inspect", "--format", "{{.Created}}", image]);
    if (["api-preview", "web-preview"].includes(service) && Date.parse(created) < Date.parse(before.capturedAt)) throw new Error("FT19B API/Web image predates source capture; rebuild Preview");
    services.push({ service, container, image, created });
  }
  const database = services.find((item) => item.service === "postgres-preview");
  const observed = run("docker", ["exec", "-i", database.container, "psql", "-X", "-qAt", "-U", "postgres", "-d", "finance_preview", "-v", "ON_ERROR_STOP=1"], "SELECT current_database()||':'||current_schema();");
  if (observed !== "finance_preview:public") throw new Error("FT19B database target mismatch");
  result = { ...before, sourceCommit, boundAt: new Date().toISOString(), origin: "https://preview.finance-tracker.localhost", project, configFile, database: "finance_preview", services };
}
mkdirSync(dirname(output), { recursive: true });
writeFileSync(output, `${JSON.stringify(result, null, 2)}\n`, { mode: 0o600 });
process.stdout.write(`${JSON.stringify({ namespace: result.namespace, productionInputHash, sourceCommit, services: result.services?.length ?? 0 })}\n`);
