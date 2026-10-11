import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, readdir, writeFile, mkdir, rm, lstat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import yaml from "js-yaml";
import ts from "typescript";
import { z } from "zod";
import { compilePilot, compilerOptions } from "./schema-pilot-compiler.mjs";

const frontend = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const repository = resolve(frontend, "../..");
const managedRoot = join(frontend, "lib/api/generated");
const configSchema = z.looseObject({ packages: z.array(z.looseObject({ path: z.string(), output_path: z.string() })) });
const registrySchema = z.object({ version: z.literal(1), entries: z.array(z.object({ name: z.string().regex(/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/), dto: z.string().regex(/^[A-Z][A-Za-z0-9]*$/), goPackage: z.string().min(1) })) });
const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");
const normalized = (path) => path.split(sep).join("/");

function contained(root, path) {
  const child = relative(root, resolve(path));
  if (!child || child.startsWith(`..${sep}`) || child === ".." || resolve(path) === resolve(root) || child.includes(":") || child.startsWith(sep)) {
    throw new Error(`Path must be a child of managed root: ${path}`);
  }
  return normalized(child);
}

export function generatedTypeModule(goPackage, config, sourceBackend, sourceManagedRoot) {
  const owners = config.packages.filter((pack) => pack.path === goPackage);
  if (owners.length !== 1) throw new Error(`Expected one tygo owner for ${goPackage}, got ${owners.length}`);
  const name = contained(sourceManagedRoot, resolve(sourceBackend, owners[0].output_path));
  if (!name.endsWith(".ts")) throw new Error(`Non-TypeScript tygo owner: ${name}`);
  return `@/lib/api/generated/${name.slice(0, -3)}`;
}

export async function filesIn(root) {
  if ((await lstat(root)).isSymbolicLink()) throw new Error(`Generated root is a symlink: ${root}`);
  const files = [];
  async function visit(directory) {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      const path = join(directory, entry.name);
      if (entry.isSymbolicLink()) throw new Error(`Generated tree contains symlink: ${path}`);
      if (entry.isDirectory()) await visit(path);
      else files.push(contained(root, path));
    }
  }
  await visit(root);
  return files.sort();
}

async function sourceFingerprint(config, sourceRoot) {
  const sources = new Set([
    "apps/backend/go.mod", "apps/backend/go.sum", "apps/backend/tools/go.mod", "apps/backend/tools/go.sum",
    "apps/backend/tygo.yaml",
    "apps/frontend/package.json", "apps/frontend/pnpm-lock.yaml", "apps/frontend/tools/contracts.mjs",
    "apps/frontend/tools/schema-pilot-compiler.mjs",
  ]);
  const backend = join(sourceRoot, "apps/backend");
  const template = "{{if .Module}}{{if .Module.Main}}{{.Dir}}{{range .GoFiles}}|{{.}}{{end}}{{range .CgoFiles}}|{{.}}{{end}}{{range .EmbedFiles}}|{{.}}{{end}}{{end}}{{end}}";
  const localFiles = execFileSync("go", ["list", "-deps", "-f", template, "./cmd/contractschema"], { cwd: backend, encoding: "utf8" });
  for (const line of localFiles.split(/\r?\n/).filter(Boolean)) {
    const [directory, ...names] = line.split("|");
    for (const name of names) sources.add(`apps/backend/${contained(backend, join(directory, name))}`);
  }
  const backendModule = (await readFile(join(backend, "go.mod"), "utf8")).match(/^module (\S+)/m)?.[1];
  if (!backendModule) throw new Error("Backend module identity missing");
  for (const pack of config.packages) {
    if (!pack.path.startsWith(`${backendModule}/`)) throw new Error(`Unsupported DTO package: ${pack.path}`);
    const directory = resolve(backend, pack.path.slice(backendModule.length + 1));
    contained(backend, directory);
    for (const name of await readdir(directory)) {
      if (name.endsWith(".go") && !name.endsWith("_test.go")) sources.add(`apps/backend/${contained(backend, join(directory, name))}`);
    }
  }
  const inputs = {};
  for (const name of [...sources].sort()) {
    const bytes = await readFile(join(sourceRoot, name), "utf8");
    inputs[name] = sha256(bytes.replaceAll("\r\n", "\n"));
  }
  return inputs;
}

export async function generateContracts(outputRoot, sourceRoot = repository) {
  const sourceBackend = join(sourceRoot, "apps/backend");
  const sourceManagedRoot = join(sourceRoot, "apps/frontend/lib/api/generated");
  const config = configSchema.parse(yaml.load(await readFile(join(sourceBackend, "tygo.yaml"), "utf8")));
  const expected = [];
  if ((await filesIn(outputRoot).catch((error) => { if (error.code === "ENOENT") return []; throw error; })).length) throw new Error("Generation output must be empty");
  await mkdir(outputRoot, { recursive: true });
  const temporary = await mkdtemp(join(tmpdir(), "finance-contract-config-"));
  try {
    const redirected = { ...config, packages: config.packages.map((pack) => {
      const name = contained(sourceManagedRoot, resolve(sourceBackend, pack.output_path));
      if (!name.endsWith(".ts") || expected.includes(name)) throw new Error(`Ambiguous or non-TypeScript tygo output: ${name}`);
      expected.push(name);
      return { ...pack, output_path: join(outputRoot, name).replaceAll("\\", "/") };
    }) };
    for (const name of expected) await mkdir(dirname(join(outputRoot, name)), { recursive: true });
    const configFile = join(temporary, "tygo.yaml");
    await writeFile(configFile, yaml.dump(redirected));
    const tygo = execFileSync("go", ["-C", "tools", "tool", "-n", "tygo"], { cwd: sourceBackend, encoding: "utf8" }).trim();
    execFileSync(tygo, ["--config", configFile, "generate"], { cwd: sourceBackend, stdio: "pipe" });
    execFileSync("go", ["run", "./cmd/contractschema", "-output", join(outputRoot, "schemas")], { cwd: sourceBackend, stdio: "pipe" });
    const registry = registrySchema.parse(JSON.parse(await readFile(join(outputRoot, "schemas/registry.json"), "utf8")));
    expected.push("schemas/registry.json");
    const names = registry.entries.map((item) => item.name);
    if (new Set(names).size !== names.length) throw new Error("Duplicate endpoint names in registry");
    for (const item of registry.entries) {
      const typeModule = generatedTypeModule(item.goPackage, config, sourceBackend, sourceManagedRoot);
      const ownerPath = join(outputRoot, `${typeModule.slice("@/lib/api/generated/".length)}.ts`);
      const owner = ts.createSourceFile(ownerPath, await readFile(ownerPath, "utf8"), ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
      const exported = owner.statements.some((statement) =>
        (ts.isInterfaceDeclaration(statement) || ts.isTypeAliasDeclaration(statement)) &&
        statement.name.text === item.dto &&
        statement.modifiers?.some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword));
      if (!exported) throw new Error(`Missing exported DTO ${item.dto} in tygo output ${typeModule} for ${item.goPackage}`);
      const schemaPath = `schemas/${item.name}.json`;
      const jsPath = `validators/${item.name}.mjs`;
      const typesPath = `validators/${item.name}.d.mts`;
      expected.push(schemaPath, jsPath, typesPath);
      const schema = JSON.parse(await readFile(join(outputRoot, schemaPath), "utf8"));
      await mkdir(join(outputRoot, "validators"), { recursive: true });
      await writeFile(join(outputRoot, jsPath), compilePilot(schema));
      await writeFile(join(outputRoot, typesPath), `import type { ${item.dto} } from "${typeModule}";\nexport declare function validate(value: unknown): value is ${item.dto};\nexport default validate;\n`);
    }
    const actual = await filesIn(outputRoot);
    if (JSON.stringify(actual) !== JSON.stringify(expected.sort())) throw new Error("Generator output differs from registry inventory");
    const artifacts = {};
    for (const name of actual) artifacts[name] = sha256(await readFile(join(outputRoot, name)));
    const manifest = {
      version: 1,
      dialect: "https://json-schema.org/draft/2020-12/schema",
      tools: {
        invopop: (await readFile(join(sourceBackend, "go.mod"), "utf8")).match(/github\.com\/invopop\/jsonschema (v\S+)/)?.[1],
        tygo: (await readFile(join(sourceBackend, "tools/go.mod"), "utf8")).match(/github\.com\/gzuidhof\/tygo (v\S+)/)?.[1],
        ajv: JSON.parse(await readFile(join(frontend, "node_modules/ajv/package.json"), "utf8")).version,
        ajvFormats: JSON.parse(await readFile(join(frontend, "node_modules/schema-ajv-formats/package.json"), "utf8")).version,
        ajvFormatsAlias: "schema-ajv-formats",
      },
      compilerOptions,
      inputs: await sourceFingerprint(config, sourceRoot),
      artifacts,
    };
    await writeFile(join(outputRoot, "contracts-manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`);
    return [...actual, "contracts-manifest.json"].sort();
  } finally {
    if (dirname(temporary) !== tmpdir() || !temporary.startsWith(join(tmpdir(), "finance-contract-config-"))) throw new Error("Unsafe temporary cleanup");
    await rm(temporary, { recursive: true, force: true });
  }
}

export async function compareContracts(expectedRoot, actualRoot) {
  const expected = await filesIn(expectedRoot);
  const actual = await filesIn(actualRoot);
  const problems = [];
  for (const name of expected) {
    if (!actual.includes(name)) problems.push(`missing: ${name}`);
    else if (!(await readFile(join(expectedRoot, name))).equals(await readFile(join(actualRoot, name)))) problems.push(`changed: ${name}`);
  }
  for (const name of actual) if (!expected.includes(name)) problems.push(`stale: ${name}`);
  if (problems.length) throw new Error(`Generated contract drift:\n${problems.join("\n")}`);
}

async function run(mode) {
  if (mode !== "check" && mode !== "generate") throw new Error("usage: node tools/contracts.mjs generate|check");
  const output = await mkdtemp(join(tmpdir(), "finance-contract-output-"));
  try {
    const names = await generateContracts(output);
    if (mode === "check") await compareContracts(output, managedRoot);
    else {
      const old = await filesIn(managedRoot);
      for (const name of names) {
        const target = join(managedRoot, name);
        contained(managedRoot, target);
        await mkdir(dirname(target), { recursive: true });
        await writeFile(target, await readFile(join(output, name)));
      }
      for (const name of old) if (!names.includes(name)) {
        const path = join(managedRoot, name);
        contained(managedRoot, path);
        if (!(await lstat(path)).isFile()) throw new Error(`Unexpected stale artifact: ${path}`);
        await rm(path);
      }
    }
    console.log(`[contracts] ${mode}: ${names.length} artifacts verified`);
  } finally {
    if (dirname(output) !== tmpdir() || !output.startsWith(join(tmpdir(), "finance-contract-output-"))) throw new Error("Unsafe output cleanup");
    await rm(output, { recursive: true, force: true });
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  run(process.argv[2]).catch((error) => { console.error(error); process.exitCode = 1; });
}
