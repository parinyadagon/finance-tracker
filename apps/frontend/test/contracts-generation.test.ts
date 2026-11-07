// @vitest-environment node
import { execFileSync } from "node:child_process";
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { compareContracts, filesIn, generateContracts, generatedTypeModule } from "@/tools/contracts.mjs";

let fixtureRoot: string;
let output: string;
const repository = resolve("../..");
const endpointNames = ["category-version-request", "create-category-request", "edit-category-request", "managed-categories", "managed-category", "managed-category-conflict", "managed-category-snapshot", "account-summary", "csrf-response", "current-session", "delete-transaction", "error-response", "expense-category", "expense-response", "health-response", "income-category", "income-response", "login-response", "managed-account", "managed-account-conflict", "managed-account-snapshot", "managed-accounts", "readiness-error", "reconciliation-created", "reconciliation-no-op", "sign-up-availability", "sign-up-response", "transaction-conflict", "transaction-detail", "transaction-filter-options", "transaction-form-preferences", "transaction-page", "transaction-summary", "transfer-response"];

beforeAll(async () => {
  fixtureRoot = await mkdtemp(join(tmpdir(), "finance-contract-test-"));
  output = join(fixtureRoot, "original");
  await generateContracts(output);
}, 60_000);

afterAll(async () => {
  if (fixtureRoot) {
    expect(dirname(fixtureRoot)).toBe(tmpdir());
    expect(fixtureRoot.startsWith(join(tmpdir(), "finance-contract-test-"))).toBe(true);
    await rm(fixtureRoot, { recursive: true, force: true });
  }
});

describe("actual generated contract inventory", () => {
  it("owns registered endpoint validators through their Go DTO modules", async () => {
    expect(await filesIn(output)).toEqual([
      "auth.ts", "contracts-manifest.json", "ledger.ts", "platform.ts",
      "schemas/registry.json",
      ...endpointNames.flatMap((name) => [`schemas/${name}.json`, `validators/${name}.d.mts`, `validators/${name}.mjs`]),
    ].sort());
    expect(await readFile(join(output, "validators/account-summary.d.mts"), "utf8")).toBe(
      'import type { AccountSummaryResponse } from "@/lib/api/generated/ledger";\nexport declare function validate(value: unknown): value is AccountSummaryResponse;\nexport default validate;\n',
    );
    expect(await readFile(join(output, "validators/account-summary.mjs"), "utf8")).not.toMatch(/\brequire\s*\(|\bimport\s|\bnew Function\b|\beval\s*\(/);
  });

  it("generates twice identically and checks without mutating committed outputs", async () => {
    const repeat = join(fixtureRoot, "repeat");
    const tracked = resolve("lib/api/generated");
    const names = await filesIn(tracked);
    const before = await Promise.all(names.map((name) => readFile(join(tracked, name))));
    await generateContracts(repeat);
    await compareContracts(output, repeat);
    await compareContracts(output, tracked);
    const after = await Promise.all(names.map((name) => readFile(join(tracked, name))));
    expect(after).toEqual(before);
    expect(await filesIn(tracked)).toEqual(names);
  }, 60_000);

  it.each(["auth.ts", "schemas/account-summary.json", "validators/account-summary.mjs", "validators/account-summary.d.mts", "schemas/transaction-detail.json", "validators/transaction-detail.mjs", "validators/transaction-detail.d.mts", "contracts-manifest.json"])("detects missing and changed %s", async (name) => {
    const target = join(fixtureRoot, name.replaceAll("/", "-"));
    await cp(output, target, { recursive: true });
    await rm(join(target, name));
    await expect(compareContracts(output, target)).rejects.toThrow(`missing: ${name}`);
    await writeFile(join(target, name), "tampered\n");
    await expect(compareContracts(output, target)).rejects.toThrow(`changed: ${name}`);
  });

  it("detects stale outputs from removed registry items and extra nested files", async () => {
    const target = join(fixtureRoot, "stale");
    await cp(output, target, { recursive: true });
    await mkdir(join(target, "schemas/deleted"));
    await writeFile(join(target, "schemas/deleted/stale.json"), "{}\n");
    await expect(compareContracts(output, target)).rejects.toThrow("stale: schemas/deleted/stale.json");
    await rm(join(target, "schemas/deleted/stale.json"));
    for (const name of ["account-summary", "transaction-detail"]) {
      await rm(join(target, `schemas/${name}.json`));
      await expect(compareContracts(target, output)).rejects.toThrow(`stale: schemas/${name}.json`);
    }
  });

  it("detects metadata-only source drift, DTO wire drift and tygo inventory changes in isolated source", async () => {
    const source = join(fixtureRoot, "source");
    for (const relative of ["apps/backend/internal", "apps/backend/migrations", "apps/backend/cmd/contractschema", "apps/backend/tools", "apps/backend/go.mod", "apps/backend/go.sum", "apps/backend/tygo.yaml", "apps/frontend/package.json", "apps/frontend/pnpm-lock.yaml", "apps/frontend/tools/contracts.mjs", "apps/frontend/tools/schema-pilot-compiler.mjs"]) {
      const target = join(source, relative);
      await mkdir(dirname(target), { recursive: true });
      await cp(join(repository, relative), target, { recursive: true });
    }
    const hookPath = join(source, "apps/backend/internal/ledger/adapter/http/contracts/transaction_detail_schema.go");
    const hook = await readFile(hookPath, "utf8");
    await writeFile(hookPath, `${hook}\n// Metadata-only generation input change.\n`);
    const metadata = join(fixtureRoot, "metadata");
    await generateContracts(metadata, source);
    expect(await readFile(join(metadata, "schemas/transaction-detail.json"), "utf8")).toBe(await readFile(join(output, "schemas/transaction-detail.json"), "utf8"));
    await expect(compareContracts(output, metadata)).rejects.toThrow("changed: contracts-manifest.json");
    await writeFile(hookPath, hook);
    const accountHookPath = join(source, "apps/backend/internal/ledger/adapter/http/contracts/account_summary_schema.go");
    const accountHook = await readFile(accountHookPath, "utf8");
    await writeFile(accountHookPath, `${accountHook}\n// Metadata-only generation input change.\n`);
    const accountMetadata = join(fixtureRoot, "account-metadata");
    await generateContracts(accountMetadata, source);
    expect(await readFile(join(accountMetadata, "schemas/account-summary.json"), "utf8")).toBe(await readFile(join(output, "schemas/account-summary.json"), "utf8"));
    await expect(compareContracts(output, accountMetadata)).rejects.toThrow("changed: contracts-manifest.json");
    await writeFile(accountHookPath, accountHook);
    const authPath = join(source, "apps/backend/internal/auth/adapter/http/auth_dto.go");
    const auth = await readFile(authPath, "utf8");
    await writeFile(authPath, `${auth}\n// Configured non-pilot DTO input change.\n`);
    const authMetadata = join(fixtureRoot, "auth-metadata");
    await generateContracts(authMetadata, source);
    expect(await readFile(join(authMetadata, "auth.ts"), "utf8")).toBe(await readFile(join(output, "auth.ts"), "utf8"));
    await expect(compareContracts(output, authMetadata)).rejects.toThrow("changed: contracts-manifest.json");
    await writeFile(authPath, auth.replace('json:"email"', 'json:"contact"'));
    const renamedIdentity = join(fixtureRoot, "renamed-identity");
    await generateContracts(renamedIdentity, source);
    const identitySchema = JSON.parse(await readFile(join(renamedIdentity, "schemas/current-session.json"), "utf8"));
    expect(identitySchema["x-ecmascript-properties"].contact).toEqual({ type: "string" });
    expect(identitySchema["x-ecmascript-properties"].email).toBeUndefined();
    expect(await readFile(join(renamedIdentity, "validators/current-session.d.mts"), "utf8")).toContain('import type { CurrentSessionResponse } from "@/lib/api/generated/auth"');
    await writeFile(authPath, auth);
    const platformPath = join(source, "apps/backend/internal/platform/httpapi/platform_dto.go");
    const platform = await readFile(platformPath, "utf8");
    await writeFile(platformPath, platform.replace('json:"token"', 'json:"csrfToken"'));
    await expect(generateContracts(join(fixtureRoot, "renamed-csrf"), source)).rejects.toThrow("schema refinement: missing token");
    await writeFile(platformPath, platform.replace("map[string][]string", "map[string][]int"));
    await expect(generateContracts(join(fixtureRoot, "changed-errors"), source)).rejects.toThrow("cannot use fieldErrors");
    await writeFile(platformPath, platform);
    const dtoPath = join(source, "apps/backend/internal/ledger/adapter/http/transaction_dto.go");
    const dto = await readFile(dtoPath, "utf8");
    await writeFile(dtoPath, dto.replace('json:"note" tstype:', 'json:"memo" tstype:'));
    const changed = join(fixtureRoot, "dto");
    await generateContracts(changed, source);
    await expect(compareContracts(output, changed)).rejects.toThrow("changed: schemas/transaction-detail.json");
    await writeFile(dtoPath, dto);
    const nestedDTO = dto.replace("type TransactionSummaryResponse struct {", 'type TransactionSummaryResponse struct {\n CompatibilityProbe *string `json:"compatibilityProbe"`');
    await writeFile(dtoPath, nestedDTO);
    const nullable = join(fixtureRoot, "nested-nullable");
    await generateContracts(nullable, source);
    const nullablePage = JSON.parse(await readFile(join(nullable, "schemas/transaction-page.json"), "utf8"));
    expect(nullablePage.properties.items["x-ecmascript-array-every"].properties.compatibilityProbe).toEqual({ anyOf: [{ type: "string" }, { type: "null" }] });
    expect(nullablePage.properties.items["x-ecmascript-array-every"].required).toContain("compatibilityProbe");
    await writeFile(dtoPath, nestedDTO.replace("CompatibilityProbe *string", "CompatibilityProbe string"));
    const nonnullable = join(fixtureRoot, "nested-nullability");
    await generateContracts(nonnullable, source);
    const nestedPage = JSON.parse(await readFile(join(nonnullable, "schemas/transaction-page.json"), "utf8"));
    expect(nestedPage.properties.items["x-ecmascript-array-every"].properties.compatibilityProbe).toEqual({ type: "string" });
    await expect(compareContracts(output, nonnullable)).rejects.toThrow("changed: schemas/transaction-page.json");
    await writeFile(dtoPath, dto);
    const accountDTOPath = join(source, "apps/backend/internal/ledger/adapter/http/account_dto.go");
    const accountDTO = await readFile(accountDTOPath, "utf8");
    await writeFile(accountDTOPath, accountDTO.replace('json:"hasBeenUsed"', 'json:"wasUsed"'));
    await expect(generateContracts(join(fixtureRoot, "account-dto"), source)).rejects.toThrow("schema refinement: missing hasBeenUsed");
    await writeFile(accountDTOPath, accountDTO);
    const registryPath = join(source, "apps/backend/cmd/contractschema/registry.go");
    const registry = await readFile(registryPath, "utf8");
    const multiRegistry = registry.replace('ledgercontracts "finance-tracker/apps/api/internal/ledger/adapter/http/contracts"', 'ledgercontracts "finance-tracker/apps/api/internal/ledger/adapter/http/contracts"\n platformhttp "finance-tracker/apps/api/internal/platform/httpapi"\n "github.com/invopop/jsonschema"').replace('ledgercontracts.TransactionDetail()', 'ledgercontracts.TransactionDetail(), contractschema.For[platformhttp.ErrorResponse]("platform-error", func(*jsonschema.Schema) error { return nil })');
    await writeFile(registryPath, multiRegistry);
    const multi = join(fixtureRoot, "multi-root");
    await generateContracts(multi, source);
    expect(await filesIn(multi)).toContain("schemas/platform-error.json");
    expect(await readFile(join(multi, "validators/platform-error.d.mts"), "utf8")).toContain('import type { ErrorResponse } from "@/lib/api/generated/platform"');
    await expect(compareContracts(output, multi)).rejects.toThrow("stale: schemas/platform-error.json");
    await writeFile(registryPath, multiRegistry.replace("platformhttp.ErrorResponse", "platformhttp.PublicError").replace('"platform-error"', '"platform-public-error"'));
    await expect(generateContracts(join(fixtureRoot, "excluded-dto"), source)).rejects.toThrow("Missing exported DTO PublicError in tygo output @/lib/api/generated/platform");
    for (const [entry, name] of [["AccountSummary", "account-summary"], ["TransactionDetail", "transaction-detail"]]) {
      await writeFile(registryPath, registry.replace(`ledgercontracts.${entry}(), `, "").replace(`, ledgercontracts.${entry}()`, ""));
      const removed = join(fixtureRoot, `removed-${name}`);
      await generateContracts(removed, source);
      for (const artifact of [`schemas/${name}.json`, `validators/${name}.mjs`, `validators/${name}.d.mts`]) {
        await expect(compareContracts(removed, output)).rejects.toThrow(`stale: ${artifact}`);
      }
    }
    await writeFile(registryPath, registry.replace(/return \[\]contractschema.Entry\{[^}]*\}/, "return []contractschema.Entry{}").replace(/(?:authcontracts|ledgercontracts|platformcontracts) "[^\"]+"\s*/g, ""));
    const emptyRegistry = join(fixtureRoot, "empty-registry");
    await generateContracts(emptyRegistry, source);
    expect(await filesIn(emptyRegistry)).toEqual(["auth.ts", "contracts-manifest.json", "ledger.ts", "platform.ts", "schemas/registry.json"]);
    await expect(compareContracts(emptyRegistry, output)).rejects.toThrow("stale: validators/account-summary.mjs");
    await expect(compareContracts(emptyRegistry, output)).rejects.toThrow("stale: validators/transaction-detail.mjs");
    await writeFile(registryPath, registry);
    const helperPath = join(source, "apps/backend/internal/platform/contractschema/metadata_added.go");
    await writeFile(helperPath, "package contractschema\nconst metadataRevision = 1\n");
    const addedMetadata = join(fixtureRoot, "added-metadata");
    await generateContracts(addedMetadata, source);
    await expect(compareContracts(output, addedMetadata)).rejects.toThrow("changed: contracts-manifest.json");
    await rm(helperPath);
    const restoredMetadata = join(fixtureRoot, "removed-metadata");
    await generateContracts(restoredMetadata, source);
    await compareContracts(output, restoredMetadata);
    const configPath = join(source, "apps/backend/tygo.yaml");
    const config = await readFile(configPath, "utf8");
    await writeFile(configPath, config.replace("generated/platform.ts", "generated/new-platform.ts"));
    const renamed = join(fixtureRoot, "inventory");
    await generateContracts(renamed, source);
    await expect(compareContracts(renamed, output)).rejects.toThrow("missing: new-platform.ts");
    await expect(compareContracts(renamed, output)).rejects.toThrow("stale: platform.ts");
  }, 180_000);
  it("rejects missing or ambiguous tygo ownership and escaped outputs", () => {
    const backend = resolve("../backend");
    const managed = resolve("lib/api/generated");
    const owner = { path: "actual/package", output_path: "../frontend/lib/api/generated/other.ts" };
    expect(generatedTypeModule(owner.path, { packages: [owner] }, backend, managed)).toBe("@/lib/api/generated/other");
    expect(() => generatedTypeModule("missing", { packages: [owner] }, backend, managed)).toThrow("Expected one tygo owner");
    expect(() => generatedTypeModule(owner.path, { packages: [owner, owner] }, backend, managed)).toThrow("got 2");
    expect(() => generatedTypeModule(owner.path, { packages: [{ ...owner, output_path: "../../escape.ts" }] }, backend, managed)).toThrow("managed root");
  });

  it("leaves checkout artifacts unchanged when the real check CLI fails", async () => {
    const tracked = resolve("lib/api/generated");
    const extra = join(tracked, "unexpected-drift.txt");
    await writeFile(extra, "deliberate drift\n");
    try {
      const names = await filesIn(tracked);
      const before = await Promise.all(names.map((name) => readFile(join(tracked, name))));
      expect(() => execFileSync(process.execPath, ["tools/contracts.mjs", "check"], { cwd: resolve("."), stdio: "pipe" })).toThrow();
      expect(await filesIn(tracked)).toEqual(names);
      expect(await Promise.all(names.map((name) => readFile(join(tracked, name))))).toEqual(before);
    } finally { await rm(extra); }
  }, 60_000);

});
