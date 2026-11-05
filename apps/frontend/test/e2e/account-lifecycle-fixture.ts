import { createHash, randomUUID } from "node:crypto";
import { spawnSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { expect, type BrowserContext, type Page, type Request, type Route, type TestInfo } from "@playwright/test";
import { z } from "zod";
import type { ManagedAccountResponse, ManagedAccountsResponse, TransactionDetailResponse } from "@/lib/api/generated/ledger";
import { isAccountSummary, isManagedAccounts } from "@/lib/api/account";
import { isTransactionDetail } from "@/lib/api/transaction";
import { isExpenseResponse, isIncomeResponse, isTransferResponse } from "@/features/transactions/api/contract";
import { chooseOption } from "./controls";
import { resolveAPIRequestTarget } from "./request-target";
import { assertLiteralAccounts, verifyOracleControls, type LiteralAccount } from "./account-lifecycle-oracle";
import { awaitProof, proofSignal, SettlementGate, type CleanupOutcome } from "./account-lifecycle-await";

const root = resolve(process.cwd(), "../..");
const targetSchema = z.object({ namespace: z.literal("FT18B"), runtimeRoot: z.string(), productionInputHash: z.string().regex(/^[a-f0-9]{64}$/), sourceCommit: z.string().regex(/^[a-f0-9]{40}$/), origin: z.literal("https://preview.finance-tracker.localhost"), project: z.literal("finance-tracker-backend"), configFile: z.string(), database: z.literal("finance_preview"), services: z.array(z.object({ service: z.string(), container: z.string(), image: z.string(), created: z.string() })) });
type Target = z.infer<typeof targetSchema>;
export type Wire = { status: number; payload: unknown };
export type Mutation = { method: "POST" | "PATCH" | "DELETE"; path: string; body: unknown; key?: string };
type Receipt = { scenario: string; proofKind: "actual-http-db-browser" | "controlled-network" | "controlled-browser" | "fixture-isolation"; facts: Record<string, string | number | boolean> };
type Options = { page: Page; info: TestInfo };
type Held = { committed: Promise<Wire>; release: () => void; close: () => Promise<void>; attempts: Mutation[] };
type Delivery = "hold" | "loss" | "protocol";
type ObservedMutationCompleted = { kind: "completed" };
type ObservedMutationFailed = { kind: "failed"; error: Error };
type ObservedMutationOutcome = ObservedMutationCompleted | ObservedMutationFailed;
type Category = { id: string; name: string };
type Categories = { income: Category; expense: Category };
const hash = (value: string) => createHash("sha256").update(value).digest("hex");
const literal = (value: string) => `'${value.replaceAll("'", "''")}'`;
function ensure(condition: unknown, id: string): asserts condition { if (!condition) throw new Error(`FT18B ${id}`); }
function run(command: string, args: string[], input?: string) {
  const result = spawnSync(command, args, { cwd: root, input, encoding: "utf8", timeout: 30_000, maxBuffer: 16 * 1024 * 1024 });
  ensure(!result.error && result.status === 0, "local observation failed"); return result.stdout.trim();
}

export class LifecycleFixture {
  readonly runId = randomUUID();
  readonly marker = `B${this.runId.slice(0, 8)}`;
  readonly username = `par237_${this.runId.replaceAll("-", "").slice(0, 16)}`;
  readonly email = `${this.username}@example.com`;
  readonly password = randomUUID();
  readonly output = resolve(root, ".audit/ft18b/runs", this.runId);
  readonly writes: Mutation[] = [];
  readonly checks: Receipt[] = [];
  readonly expected = new Map<string, LiteralAccount>();
  readonly screenshots: string[] = [];
  owner?: string;
  private readonly database: string;
  private readonly baseline: string;
  readonly settlement = new SettlementGate();
  private readonly releases = new Set<() => void>();
  private readonly observedMutations = new WeakMap<Request, ReturnType<typeof proofSignal<void>>>();
  private readonly contexts = new Set<BrowserContext>();

  constructor(readonly target: Target, productionInputHash: string) {
    ensure(target.productionInputHash === productionInputHash, "production source mismatch");
    ensure(run("git", ["rev-parse", "HEAD"]) === target.sourceCommit, "commit mismatch");
    ensure(resolve(target.runtimeRoot) === root, "runtime root mismatch");
    ensure(resolve(target.configFile) === resolve(root, "infra/compose.yaml"), "configuration mismatch");
    ensure(target.services.length === 4 && new Set(target.services.map((item) => item.service)).size === 4 && ["postgres-preview", "api-preview", "web-preview", "caddy"].every((name) => target.services.some((item) => item.service === name)), "service inventory mismatch");
    for (const service of target.services) {
      ensure(run("docker", ["ps", "--filter", `label=com.docker.compose.project=${target.project}`, "--filter", `label=com.docker.compose.service=${service.service}`, "--format", "{{.ID}}"]) === service.container, "container mismatch");
      ensure(run("docker", ["inspect", "--format", "{{.Image}}", service.container]) === service.image, "image mismatch");
      const labels = z.record(z.string(), z.string()).parse(JSON.parse(run("docker", ["inspect", "--format", "{{json .Config.Labels}}", service.container])));
      ensure(resolve(labels["com.docker.compose.project.working_dir"]) === resolve(root, "infra") && resolve(labels["com.docker.compose.project.config_files"]) === resolve(target.configFile), "runtime ownership mismatch");
    }
    const database = target.services.find((item) => item.service === "postgres-preview"); ensure(database, "database missing"); this.database = database.container;
    this.baseline = this.financialFingerprint();
  }
  sql(statement: string) { return run("docker", ["exec", "-i", this.database, "psql", "-X", "-qAt", "-U", "postgres", "-d", "finance_preview", "-v", "ON_ERROR_STOP=1"], `SET standard_conforming_strings=on;\n${statement}`); }
  financialFingerprint() {
    const scope = this.owner ? ` WHERE user_id<>${literal(this.owner)}` : "";
    return hash(this.sql(`SELECT COALESCE(jsonb_agg(x ORDER BY key),'[]') FROM (SELECT 'a:'||id AS key,to_jsonb(a) AS value FROM accounts a${scope} UNION ALL SELECT 'c:'||id,to_jsonb(c) FROM categories c${scope} UNION ALL SELECT 't:'||id,to_jsonb(t) FROM transactions t${scope}) x;`));
  }
  ownContext(context: BrowserContext) { this.contexts.add(context); }
  private settleObservedMutation(request: Request, outcome: ObservedMutationOutcome) {
    const signal = this.observedMutations.get(request);
    if (!signal) return;
    this.observedMutations.delete(request);
    if (outcome.kind === "completed") signal.resolve();
    else signal.reject(outcome.error);
  }
  async observe(page: Page) {
    this.ownContext(page.context());
    page.on("request", (request) => {
      const url = new URL(request.url());
      if (url.origin !== this.target.origin || !url.pathname.startsWith("/api/") || !["POST", "PATCH", "DELETE"].includes(request.method())) return;
      const signal = proofSignal<void>(); this.observedMutations.set(request, signal); this.settlement.track(signal.promise);
    });
    page.on("response", (response) => {
      if (response.status() !== 204) return;
      this.settleObservedMutation(response.request(), { kind: "completed" });
    });
    page.on("requestfinished", (request) => { this.settleObservedMutation(request, { kind: "completed" }); });
    page.on("requestfailed", (request) => {
      this.settleObservedMutation(request, { kind: "failed", error: new Error(`unsettled browser mutation ${request.method()} ${new URL(request.url()).pathname}`) });
    });
    await this.route(page, "**/api/**", async (route) => {
      ensure(new URL(route.request().url()).origin === this.target.origin, "browser request origin mismatch");
      if (["POST", "PATCH", "DELETE"].includes(route.request().method())) {
        const headers = await route.request().allHeaders();
        this.writes.push({ method: z.enum(["POST", "PATCH", "DELETE"]).parse(route.request().method()), path: new URL(route.request().url()).pathname, body: JSON.parse(route.request().postData() ?? "null") as unknown, key: headers["idempotency-key"] }); await this.journal();
      }
      await route.continue();
    });
  }
  async route(page: Page, pattern: string, handler: (route: Route) => Promise<void>) {
    await page.route(pattern, (route) => this.settlement.track(handler(route)));
  }
  retainRelease(release: () => void) { this.releases.add(release); }
  releaseAll() { for (const release of this.releases) release(); }
  async closeOwnedContexts(): Promise<CleanupOutcome> {
    this.releaseAll();
    let result = await this.settlement.quiescence();
    for (const context of [...this.contexts].reverse()) {
      try { await awaitProof(context.close(), "owned context close"); }
      catch (error) { result = { kind: "withheld", reason: error instanceof Error ? error.message : "owned context close failed" }; }
    }
    const afterClose = await this.settlement.quiescence();
    return result.kind === "passed" ? afterClose : result;
  }
  async journal() {
    await mkdir(this.output, { recursive: true });
    writeFileSync(resolve(this.output, "private-manifest.json"), JSON.stringify({ namespace: "FT18B", runId: this.runId, target: this.target, baselineFingerprint: this.baseline, username: this.username, email: this.email, password: this.password, owner: this.owner, writes: this.writes, expected: [...this.expected.values()] }, null, 2), { mode: 0o600 });
  }
  record(scenario: string, facts: Receipt["facts"], proofKind: Receipt["proofKind"] = "actual-http-db-browser") {
    this.checks.push({ scenario, proofKind, facts });
    writeFileSync(resolve(this.output, "progress.json"), JSON.stringify({ namespace: "FT18B", runId: this.runId, checks: this.checks }, null, 2), { mode: 0o600 });
  }
  async send(page: Page, mutation: Mutation): Promise<Wire> {
    ensure(new URL(page.url()).origin === this.target.origin, "mutation page origin mismatch");
    this.writes.push(mutation); await this.journal();
    return awaitProof(this.settlement.track(page.evaluate(async (command) => {
      const bootstrap = await fetch("/api/auth/csrf", { cache: "no-store", signal: AbortSignal.timeout(10_000) }); const csrf = await bootstrap.json();
      const response = await fetch(command.path, { method: command.method, signal: AbortSignal.timeout(10_000), headers: { "Content-Type": "application/json", "X-CSRF-Token": csrf.token, ...(command.key ? { "Idempotency-Key": command.key } : {}) }, body: JSON.stringify(command.body) });
      return { status: response.status, payload: response.status === 204 ? null : await response.json() as unknown };
    }, mutation)), "fixture mutation");
  }
  async read(page: Page, path: string): Promise<unknown> {
    return awaitProof(page.evaluate(async (path) => { const response = await fetch(path, { cache: "no-store", signal: AbortSignal.timeout(10_000) }); if (!response.ok) throw new Error(`read ${response.status}`); return response.json() as unknown; }, path), "fixture read");
  }
  async management(page: Page): Promise<ManagedAccountsResponse> { const value = await this.read(page, "/api/accounts/management"); ensure(isManagedAccounts(value), "management contract"); return value; }
  async account(page: Page, alias: string, balanceMinor: string, onboarding = false) {
    const wire = await this.send(page, { method: "POST", path: onboarding ? "/api/onboarding/complete" : "/api/accounts", body: { name: `${this.marker} ${alias}`, type: "cash", openingBalanceMinor: balanceMinor, trackingStartDate: "2026-09-24" } });
    ensure(wire.status === 201 && isAccountSummary(wire.payload), "account seed");
    this.expected.set(wire.payload.id, { id: wire.payload.id, balanceMinor, version: 1, archived: false }); await this.journal();
    return { ...wire.payload, archived: false };
  }
  async register(page: Page) {
    await this.journal(); await page.goto("/sign-up");
    ensure(new URL(page.url()).origin === this.target.origin, "signup origin mismatch");
    await expect.poll(async () => { await page.getByRole("button", { name: "สร้างบัญชี", exact: true }).click(); return page.getByLabel("ชื่อผู้ใช้", { exact: true }).getAttribute("aria-invalid"); }).toBe("true");
    await page.getByLabel("ชื่อผู้ใช้", { exact: true }).fill(this.username); await page.getByLabel("อีเมล", { exact: true }).fill(this.email);
    await page.getByLabel("รหัสผ่าน", { exact: true }).fill(this.password); await page.getByLabel("ยืนยันรหัสผ่าน", { exact: true }).fill(this.password);
    const saved = page.waitForResponse((response) => response.url().endsWith("/api/auth/sign-up") && response.request().method() === "POST");
    await page.getByRole("button", { name: "สร้างบัญชี", exact: true }).click(); expect((await saved).status()).toBe(201);
    await expect(page).toHaveURL(/\/onboarding$/);
    await expect(page.getByRole("button", { name: "สร้างบัญชีแรก", exact: true })).toBeVisible();
    const preparationSettlement = await this.settlement.quiescence();
    ensure(preparationSettlement.kind === "passed", "onboarding preparation settlement");
    this.owner = z.uuid().parse(this.sql(`SELECT id FROM users WHERE username=${literal(this.username)} AND email=${literal(this.email)};`)); await this.journal();
  }
  async assertMoney(page: Page, total: string) {
    const actual = await this.management(page); assertLiteralAccounts([...this.expected.values()], actual.accounts);
    expect(this.sql(`SELECT count(*) FROM accounts WHERE user_id=${literal(this.owner ?? "")};`)).toBe(String(this.expected.size));
    await page.goto("/"); await expect(page.getByLabel(`ยอดเงินรวม ${total}`, { exact: true })).toBeVisible();
    await expect(page.getByRole("list", { name: "บัญชีที่ใช้งาน", exact: true }).getByRole("listitem")).toHaveCount(actual.accounts.filter((item) => !item.archived).length);
    await expect(page.getByRole("list", { name: "บัญชีที่เก็บไว้", exact: true }).getByRole("listitem")).toHaveCount(actual.accounts.filter((item) => item.archived).length);
    this.record("TC12.literal-total", { expected: total, active: actual.accounts.filter((item) => !item.archived).length, archived: actual.accounts.filter((item) => item.archived).length });
  }
  async uiAction(page: Page, account: ManagedAccountResponse, action: "archive" | "unarchive" | "delete", expectedStatus = 200) {
    await page.goto("/settings/accounts");
    await page.getByRole("button", { name: `${action === "archive" ? "เก็บบัญชี" : action === "unarchive" ? "นำกลับมาใช้งาน" : "ลบถาวร"} ${account.name}`, exact: true }).click();
    if (action === "archive") {
      const observed = this.expected.get(account.id); ensure(observed, "archive warning target");
      if (observed.balanceMinor === "0") await expect(page.getByRole("alertdialog").getByText("ยอดไม่เป็นศูนย์", { exact: true })).toHaveCount(0);
      else await expect(page.getByRole("alertdialog")).toContainText(BigInt(observed.balanceMinor) < BigInt(0) ? "มียอดติดลบ" : "ยังมียอดคงเหลือ");
    }
    const path = `/api/accounts/${account.id}${action === "delete" ? "" : `/${action}`}`;
    const result = page.waitForResponse((response) => new URL(response.url()).pathname === path && response.request().method() === (action === "delete" ? "DELETE" : "POST"));
    await page.getByRole("button", { name: `ยืนยัน${action === "archive" ? "เก็บบัญชี" : action === "unarchive" ? "นำกลับมาใช้งาน" : "ลบบัญชีถาวร"}`, exact: true }).click();
    const response = await result; expect(response.status()).toBe(expectedStatus);
    if (expectedStatus === 200 || expectedStatus === 204) {
      const before = this.expected.get(account.id); ensure(before, "expected target");
      if (action === "delete") this.expected.delete(account.id);
      else this.expected.set(account.id, { ...before, version: before.version + 1, archived: action === "archive" });
      await expect(page.getByRole("alertdialog")).toHaveCount(0); await this.journal();
      if (action === "delete") await expect(page.getByRole("heading", { name: account.name, exact: true })).toHaveCount(0);
      else await expect(page.getByRole("region", { name: action === "archive" ? "บัญชีที่เก็บไว้" : "บัญชีที่ใช้งาน", exact: true })).toContainText(account.name);
    }
    return response;
  }
  async hold(page: Page, path: string, delivery: Delivery): Promise<Held> {
    const target = resolveAPIRequestTarget(this.target.origin), attempts: Mutation[] = [];
    let release!: () => void;
    const wait = new Promise<void>((yes) => { release = yes; }), result = proofSignal<Wire>();
    this.releases.add(release);
    const pattern = `**${path}`;
    const handler = async (route: Route) => {
      ensure(new URL(route.request().url()).origin === this.target.origin, "held request origin mismatch");
      if (route.request().method() === "GET") { await route.continue(); return; }
      const headers = await route.request().allHeaders();
      const method = z.enum(["POST", "PATCH", "DELETE"]).parse(route.request().method());
      const mutation = { method, path, body: JSON.parse(route.request().postData() ?? "null") as unknown, key: headers["idempotency-key"] };
      attempts.push(mutation); this.writes.push(mutation); await this.journal();
      try {
        const response = await route.fetch({ timeout: 10_000, url: `${target.baseURL}${path}`, headers: { ...headers, Host: target.host } });
        const wire = { status: response.status(), payload: response.status() === 204 ? null : await response.json() as unknown };
        this.settleObservedMutation(route.request(), { kind: "completed" });
        if (attempts.length === 1) {
          result.resolve(wire); await wait;
          if (delivery === "loss") { await route.abort("failed"); return; }
          if (delivery === "protocol") { await route.fulfill({ response, json: { malformed: true } }); return; }
        }
        try { await route.fulfill({ response }); }
        catch (error) { if (new URL(page.url()).pathname !== "/login") throw error; }
      } catch (error) { result.reject(error); throw error; }
    };
    const handlers = new Set<Promise<void>>();
    const tracked = (route: Route) => {
      const pending = this.settlement.track(handler(route)); handlers.add(pending);
      void pending.then(() => handlers.delete(pending), () => handlers.delete(pending));
      return pending;
    };
    await page.route(pattern, tracked);
    return { attempts, committed: result.promise, release, close: async () => {
      release();
      try {
        if (!page.isClosed()) await awaitProof(page.unroute(pattern, tracked), "held handler detach");
        await awaitProof(Promise.allSettled([...handlers]), "held handler settlement");
      } catch (error) { this.settlement.track(Promise.reject(error)); }
      finally { this.releases.delete(release); }
    } };
  }
  async screenshot(page: Page, name: string) {
    const path = resolve(this.output, `${name}.png`); await page.screenshot({ path, fullPage: false, mask: [page.locator("aside p"), page.locator("input[readonly]")] }); this.screenshots.push(name);
  }
  async cleanup() {
    if (!this.owner) {
      const found = this.sql(`SELECT id FROM users WHERE username=${literal(this.username)} AND email=${literal(this.email)};`);
      if (!found) return; this.owner = z.uuid().parse(found);
    }
    ensure(/^par237_[a-f0-9]{16}$/.test(this.username), "cleanup namespace");
    const owner = literal(this.owner);
    const plannedNames = this.writes.flatMap((write) => {
      const body = write.body;
      return body && typeof body === "object" && "name" in body && typeof body.name === "string" ? [body.name] : [];
    });
    const names = z.array(z.string()).parse(JSON.parse(this.sql(`SELECT COALESCE(jsonb_agg(name),'[]') FROM accounts WHERE user_id=${owner};`)));
    ensure(names.every((name) => plannedNames.includes(name)), "cleanup refuses unplanned account");
    const rows = z.array(z.string().nullable()).parse(JSON.parse(this.sql(`SELECT COALESCE(jsonb_agg(note),'[]') FROM transactions WHERE user_id=${owner};`)));
    ensure(rows.every((note) => note?.startsWith(this.marker)), "cleanup refuses unplanned transaction");
    const snapshotSQL = `SELECT jsonb_build_object('owner',(SELECT jsonb_build_object('id',id,'username',username,'email',email) FROM users WHERE id=${owner}),'accounts',(SELECT COALESCE(jsonb_agg(to_jsonb(a) ORDER BY id),'[]') FROM accounts a WHERE user_id=${owner}),'categories',(SELECT COALESCE(jsonb_agg(to_jsonb(c) ORDER BY id),'[]') FROM categories c WHERE user_id=${owner}),'transactions',(SELECT COALESCE(jsonb_agg(to_jsonb(t) ORDER BY id),'[]') FROM transactions t WHERE user_id=${owner}),'claims',(SELECT COALESCE(jsonb_agg(to_jsonb(i) ORDER BY operation,idempotency_key),'[]') FROM idempotency_records i WHERE user_id=${owner}))`;
    const guard = this.sql(snapshotSQL);
    this.sql(`BEGIN; LOCK TABLE users,accounts,categories,transactions,idempotency_records IN SHARE ROW EXCLUSIVE MODE;
DO $$ BEGIN IF NOT EXISTS(SELECT 1 FROM users WHERE id=${owner} AND username=${literal(this.username)} AND email=${literal(this.email)}) OR ${literal(guard)}::jsonb <> (${snapshotSQL}) THEN RAISE EXCEPTION 'FT18B cleanup guard changed'; END IF; END $$;
DELETE FROM idempotency_records WHERE user_id=${owner}; DELETE FROM transactions WHERE user_id=${owner}; DELETE FROM accounts WHERE user_id=${owner}; DELETE FROM categories WHERE user_id=${owner}; DELETE FROM sessions WHERE user_id=${owner}; DELETE FROM security_events WHERE user_id=${owner}; DELETE FROM users WHERE id=${owner} AND username=${literal(this.username)} AND email=${literal(this.email)}; COMMIT;`);
    expect(this.sql(`SELECT count(*) FROM users WHERE id=${owner};`)).toBe("0");
    expect(this.financialFingerprint()).toBe(this.baseline); this.record("fixture.cleanup", { ownedRowsRemoved: true, nonfixtureUnchanged: true }, "fixture-isolation");
  }
}

async function latestAndDecide(page: Page, editor = false) {
  await page.getByRole("button", { name: "ตรวจสถานะบัญชี", exact: true }).click();
  await page.getByRole("button", { name: editor ? "โหลดข้อมูลล่าสุด" : "ใช้ข้อมูลล่าสุดเพื่อตัดสินใจใหม่", exact: true }).click();
}

async function verifyPresentation(fixture: LifecycleFixture, page: Page, account: ManagedAccountResponse) {
  for (const width of [320, 390, 768, 1024, 1440]) for (const theme of ["light", "dark"] as const) {
    await page.setViewportSize({ width, height: width === 320 ? 568 : 900 });
    await page.getByRole("button", { name: theme === "light" ? "ใช้ธีมสว่าง" : "ใช้ธีมมืด", exact: true }).click();
    const trigger = page.getByRole("button", { name: `เก็บบัญชี ${account.name}`, exact: true }); await trigger.focus(); await page.keyboard.press(theme === "light" ? "Enter" : "Space");
    const dialog = page.getByRole("alertdialog"); await expect(dialog).toBeVisible();
    await expect(dialog).toContainText("มียอดติดลบ");
    await expect(dialog.getByRole("button", { name: "ยกเลิก", exact: true })).toBeFocused();
    await page.keyboard.press("Shift+Tab"); await expect(dialog.getByRole("button", { name: "ยืนยันเก็บบัญชี", exact: true })).toBeFocused();
    await page.keyboard.press("Tab"); await expect(dialog.getByRole("button", { name: "ยกเลิก", exact: true })).toBeFocused();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    expect(await dialog.evaluate((element) => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(1);
    for (const button of await dialog.getByRole("button").all()) { await button.scrollIntoViewIfNeeded(); const box = await button.boundingBox(); ensure(box, "visible button"); expect(box.height).toBeGreaterThanOrEqual(width < 768 ? 44 : 36); expect(box.x).toBeGreaterThanOrEqual(0); expect(box.x + box.width).toBeLessThanOrEqual(width); expect(box.y).toBeGreaterThanOrEqual(0); expect(box.y + box.height).toBeLessThanOrEqual(page.viewportSize()?.height ?? 900); }
    await fixture.screenshot(page, `TC14-${theme}-${width}`); await page.keyboard.press("Escape"); await expect(dialog).toHaveCount(0); await expect(trigger).toBeFocused();
    fixture.record(`TC14.${theme}.${width}`, { width, noOverflow: true, keyboardTrap: true, returnedFocus: true });
  }
}

export async function lifecycleSourceHashes() {
  const paths = ["test/e2e/account-lifecycle.spec.ts", "test/e2e/account-lifecycle-fixture.ts", "test/e2e/account-lifecycle-await.ts", "test/e2e/account-lifecycle-oracle.ts", "test/e2e/account-lifecycle-c-journeys.ts", "test/account-lifecycle-await.test.ts", "test/account-lifecycle-oracle.test.ts"];
  return Object.fromEntries(await Promise.all(paths.map(async (path) => [path, hash(await readFile(resolve(root, "apps/frontend", path), "utf8"))])));
}

export async function bindLifecycleFixture(info: TestInfo) {
  const targetFile = process.env.FT18B_TARGET_FILE; ensure(targetFile, "explicit target required");
  const target = targetSchema.parse(JSON.parse(await readFile(resolve(targetFile), "utf8")));
  ensure(info.project.use.baseURL === target.origin, "browser baseURL mismatch before authentication");
  const sourceNow = resolve(root, ".audit/ft18b", `private-current-inputs-${randomUUID()}.json`);
  run("node", ["apps/frontend/tools/account-lifecycle-runtime.mjs", "--capture", "--output", sourceNow]);
  const productionInputHash = z.object({ productionInputHash: z.string() }).parse(JSON.parse(await readFile(sourceNow, "utf8"))).productionInputHash;
  expect(info.retry).toBe(0); expect(info.config.workers).toBe(1);
  return new LifecycleFixture(target, productionInputHash);
}

export async function runAccountLifecycleProof({ page, info }: Options) {
  verifyOracleControls();
  const testSourceHashes = await lifecycleSourceHashes();
  const targetFile = process.env.FT18B_TARGET_FILE; ensure(targetFile, "explicit target required");
  const target = targetSchema.parse(JSON.parse(await readFile(resolve(targetFile), "utf8")));
  ensure(info.project.use.baseURL === target.origin, "browser baseURL mismatch before authentication");
  const sourceNow = resolve(root, ".audit/ft18b", `private-current-inputs-${randomUUID()}.json`);
  run("node", ["apps/frontend/tools/account-lifecycle-runtime.mjs", "--capture", "--output", sourceNow]);
  const productionInputHash = z.object({ productionInputHash: z.string() }).parse(JSON.parse(await readFile(sourceNow, "utf8"))).productionInputHash;
  let refused = 0;
  for (const wrong of [{ ...target, productionInputHash: "0".repeat(64) }, { ...target, sourceCommit: "0".repeat(40) }, { ...target, configFile: resolve(root, "wrong.yaml") }, { ...target, services: target.services.map((item, index) => index === 0 ? { ...item, image: `sha256:${"0".repeat(64)}` } : item) }]) {
    try { new LifecycleFixture(wrong, productionInputHash); } catch { refused++; }
  }
  expect(refused).toBe(4);
  const fixture = new LifecycleFixture(target, productionInputHash); await fixture.journal();
  expect(info.retry).toBe(0); expect(info.config.workers).toBe(1);
  fixture.record("runner.identity", { project: info.project.name, retry: info.retry, workers: info.config.workers });
  fixture.record("fixture.binding-controls", { wrongSourceHash: true, wrongCommit: true, wrongConfig: true, wrongImage: true }, "fixture-isolation");
  await fixture.observe(page);
  const pageErrors: string[] = []; page.on("pageerror", (error) => pageErrors.push(error.name));
  const unexpectedConsole: string[] = []; let expectedNetworkConsole = 0;
  page.on("console", (message) => {
    if (message.type() !== "error") return;
    if (/Failed to load resource:.*(?:net::ERR_FAILED|status of (?:401|404|409|422|503))/.test(message.text())) expectedNetworkConsole++;
    else unexpectedConsole.push(hash(message.text()));
  });
  let primary: string | null = null, cleanup: string | null = null;
  try {
    await fixture.register(page);
    const base = await fixture.account(page, "หลัก", "0", true);
    await fixture.uiAction(page, base, "archive", 422); await expect(page.getByRole("alertdialog")).toContainText("อย่างน้อยหนึ่งบัญชี");
    await fixture.uiAction(page, base, "delete", 422); fixture.record("TC3.last-active", { archive: 422, delete: 422 });
    const zero = await fixture.account(page, "ศูนย์", "0");
    const positive = await fixture.account(page, "บวก", "1000");
    const negative = await fixture.account(page, "ติดลบและชื่อบัญชีภาษาไทยยาวสำหรับค่าใช้จ่ายของครอบครัว", "-500");
    await fixture.account(page, "สำรอง", "0");
    await fixture.assertMoney(page, "฿5.00");
    await fixture.uiAction(page, zero, "archive"); await fixture.uiAction(page, zero, "unarchive"); await fixture.uiAction(page, zero, "delete", 204);
    fixture.record("TC1.groups-lifecycle", { archive: 200, unarchive: 200, delete: 204, completeSnapshot: true });
    const categories = z.object({ income: z.array(z.object({ id: z.string(), name: z.string() })), expense: z.array(z.object({ id: z.string(), name: z.string() })) }).parse({ income: await fixture.read(page, "/api/categories/income"), expense: await fixture.read(page, "/api/categories/expense") });
    ensure(categories.income[0] && categories.expense[0], "seed categories"); const category: Categories = { income: categories.income[0], expense: categories.expense[0] };
    await page.goto("/settings/accounts"); await page.getByRole("button", { name: `เก็บบัญชี ${positive.name}`, exact: true }).click();
    await expect(page.getByRole("alertdialog")).toContainText("ยอดไม่เป็นศูนย์");
    const income = await fixture.send(page, { method: "POST", path: "/api/transactions/income", key: randomUUID(), body: { destinationAccountId: positive.id, categoryId: category.income.id, amountMinor: "500", note: `${fixture.marker} balance change`, occurredAt: new Date().toISOString() } });
    ensure(income.status === 201 && isIncomeResponse(income.payload), "real balance transaction receipt");
    const incomeDetail = await fixture.read(page, `/api/transactions/${income.payload.id}`);
    ensure(isTransactionDetail(incomeDetail), "real balance transaction detail");
    expect(await fixture.read(page, "/api/transactions/form-preferences?type=income")).toMatchObject({ lastAccountId: positive.id });
    fixture.expected.set(positive.id, { id: positive.id, balanceMinor: "1500", version: 1, archived: false });
    const conflict = page.waitForResponse((response) => new URL(response.url()).pathname === `/api/accounts/${positive.id}/archive` && response.request().method() === "POST");
    await page.getByRole("button", { name: "ยืนยันเก็บบัญชี", exact: true }).click();
    const conflictResponse = await conflict; expect(conflictResponse.status()).toBe(409); expect(await conflictResponse.json()).toMatchObject({ reason: "balance_changed", currentVersion: 1 });
    await latestAndDecide(page); await expect(page.getByRole("alertdialog")).toContainText("฿15.00");
    const reconfirmedArchive = page.waitForResponse((response) => new URL(response.url()).pathname === `/api/accounts/${positive.id}/archive` && response.request().method() === "POST");
    await page.getByRole("button", { name: "ยืนยันเก็บบัญชี", exact: true }).click(); expect((await reconfirmedArchive).status()).toBe(200); await expect(page.getByRole("alertdialog")).toHaveCount(0);
    fixture.expected.set(positive.id, { id: positive.id, balanceMinor: "1500", version: 2, archived: true });
    expect(await fixture.read(page, "/api/transactions/form-preferences?type=income")).toMatchObject({ lastAccountId: null });
    fixture.record("TC13.archived-preference", { lastAccountBeforeArchiveMatched: true, archivedHintCleared: true });
    await fixture.assertMoney(page, "฿10.00"); fixture.record("TC2.fresh-balance", { oldBalance: "1000", newBalance: "1500", version: 1, firstStatus: 409, explicitReconfirm: true });
    await fixture.uiAction(page, positive, "delete", 422); await expect(page.getByRole("alertdialog")).toContainText("ประวัติ");
    await fixture.uiAction(page, positive, "unarchive");
    await fixture.uiAction(page, negative, "archive");
    const collision = await fixture.account(page, negative.name.slice(fixture.marker.length + 1), "0");
    await page.goto("/settings/accounts"); await page.getByRole("button", { name: `แก้ไข ${base.name}`, exact: true }).click(); await page.getByLabel("ชื่อบัญชี", { exact: true }).fill(`${fixture.marker} พัก draft`); await page.getByRole("button", { name: "ปิด", exact: true }).click();
    await page.getByRole("button", { name: `นำกลับมาใช้งาน ${negative.name}`, exact: true }).click();
    const collisionResponse = page.waitForResponse((response) => new URL(response.url()).pathname === `/api/accounts/${negative.id}/unarchive` && response.request().method() === "POST");
    await page.getByRole("button", { name: "ยืนยันนำกลับมาใช้งาน", exact: true }).click(); expect((await collisionResponse).status()).toBe(422);
    await expect(page.getByRole("alertdialog")).toContainText("ชื่อบัญชีชน"); await page.getByRole("button", { name: "เปลี่ยนชื่อบัญชีที่เก็บไว้", exact: true }).click();
    const renamed = `${fixture.marker} เปลี่ยนชื่อบัญชีติดลบสำหรับเงินสำรองและค่าใช้จ่ายของครอบครัว`;
    await page.getByLabel("ชื่อบัญชี", { exact: true }).fill(renamed); await expect(page.getByLabel("ยอดตั้งต้น (บาท)")).toBeDisabled();
    fixture.writes.push({ method: "PATCH", path: `/api/accounts/${negative.id}/archived-metadata`, body: { name: renamed } }); await fixture.journal();
    const metadataResponse = page.waitForResponse((response) => new URL(response.url()).pathname === `/api/accounts/${negative.id}/archived-metadata` && response.request().method() === "PATCH");
    await page.getByRole("button", { name: "บันทึกการแก้ไข", exact: true }).click(); expect((await metadataResponse).status()).toBe(200); await expect(page.getByRole("dialog")).toHaveCount(0);
    fixture.expected.set(negative.id, { id: negative.id, balanceMinor: "-500", version: 3, archived: true });
    await page.getByRole("button", { name: `แก้ไข ${base.name}`, exact: true }).click(); await expect(page.getByLabel("ชื่อบัญชี", { exact: true })).toHaveValue(`${fixture.marker} พัก draft`); await page.getByRole("button", { name: "ปิด", exact: true }).click();
    await fixture.uiAction(page, { ...negative, name: renamed }, "unarchive"); fixture.record("TC3.collision-rename-parked-draft", { duplicate: 422, metadataOnly: true, draftPreserved: true, explicitUnarchive: true });
    await verifyPresentation(fixture, page, { ...negative, name: renamed });
    await verifyRemainingFlows(fixture, page, category, base, positive, { ...negative, name: renamed }, collision, incomeDetail);
    for (const required of ["TC1.groups-lifecycle", "TC2.fresh-balance", "TC3.last-active", "TC3.collision-rename-parked-draft", "TC4.pending-focus", "TC5.version-validation-draft", "TC6.external-lifecycle", "TC7.committed-response-loss", "TC7.failed-latest", "TC7.late-session", "TC8.actual-generated-contracts", "TC9.stale-unsubmitted", "TC10.retained-income", "TC10.retained-reconciliation", "TC11.historical-references", "TC12.literal-total", "TC12.dashboard-failed-read", "TC13.shared-revision-pre-fence-read"]) ensure(fixture.checks.some((check) => check.scenario === required), `required receipt ${required}`);
    ensure(fixture.checks.filter((check) => check.scenario.startsWith("TC14.")).length === 10, "all presentation receipts");
    expect(pageErrors).toEqual([]); expect(unexpectedConsole).toEqual([]);
    fixture.record("page.health", { noFrameworkErrors: true, unexpectedConsoleErrors: unexpectedConsole.length, expectedNetworkConsole });
    run("node", ["apps/frontend/tools/account-lifecycle-runtime.mjs", "--capture", "--output", sourceNow]);
    expect(z.object({ productionInputHash: z.string() }).parse(JSON.parse(await readFile(sourceNow, "utf8"))).productionInputHash).toBe(target.productionInputHash);
  } catch (error) { primary = error instanceof Error ? error.message : "unknown failure"; throw error; }
  finally {
    let cleanupOutcome = await fixture.closeOwnedContexts();
    if (cleanupOutcome.kind === "passed") {
      try { await fixture.cleanup(); }
      catch (error) { cleanup = error instanceof Error ? error.message : "cleanup failure"; cleanupOutcome = { kind: "failed", reason: cleanup }; }
    }
    try {
      expect(await lifecycleSourceHashes()).toEqual(testSourceHashes);
      await writeFile(resolve(fixture.output, "report.json"), JSON.stringify({ namespace: "FT18B", runId: fixture.runId, sourceCommit: target.sourceCommit, productionInputHash: target.productionInputHash, testSourceHashes, images: target.services.map(({ service, image }) => ({ service, image })), primary: primary || cleanupOutcome.kind !== "passed" ? "failed" : null, failure: primary, expected: "all named assertions and owned settlement pass", actual: primary ?? "all assertions completed", cleanup: cleanupOutcome.kind, cleanupOutcome, checks: fixture.checks, screenshots: fixture.screenshots, limitations: ["Chromium emulation; physical devices, Safari, assistive technology and owner acceptance remain unverified.", "Controlled network faults are labeled separately from forwarded real commits."] }, null, 2));
    } catch (error) { if (!primary) throw error; }
    if (!primary && cleanupOutcome.kind !== "passed") throw new Error("FT18B cleanup failed or withheld; retain private manifest for recovery");
  }
}

async function verifyRemainingFlows(fixture: LifecycleFixture, page: Page, category: Categories, base: ManagedAccountResponse, positive: ManagedAccountResponse, negative: ManagedAccountResponse, collision: ManagedAccountResponse, income: TransactionDetailResponse) {
  await page.setViewportSize({ width: 1024, height: 900 });
  const held = await fixture.hold(page, `/api/accounts/${negative.id}/archive`, "hold");
  try {
    await page.getByRole("button", { name: `เก็บบัญชี ${negative.name}`, exact: true }).click();
    await page.getByRole("button", { name: "ยืนยันเก็บบัญชี", exact: true }).evaluate((button: HTMLButtonElement) => { button.click(); button.click(); });
    expect((await awaitProof(held.committed, "pending Archive commit")).status).toBe(200); expect(held.attempts).toHaveLength(1);
    await page.keyboard.press("Escape"); await expect(page.getByRole("alertdialog")).toBeVisible(); await expect(page.getByRole("button", { name: "ยกเลิก", exact: true })).toBeDisabled();
    held.release(); await expect(page.getByRole("alertdialog")).toHaveCount(0);
    fixture.expected.set(negative.id, { id: negative.id, balanceMinor: "-500", version: 5, archived: true });
    await expect(page.getByRole("heading", { name: "จัดการบัญชีการเงิน" })).toBeFocused();
    fixture.record("TC4.pending-focus", { forwardedCommit: 200, requests: held.attempts.length, escapeBlocked: true, stableFocus: true });
  } finally { await held.close(); }
  const unknown = await fixture.hold(page, `/api/accounts/${collision.id}/archive`, "loss");
  try {
    await page.getByRole("button", { name: `เก็บบัญชี ${collision.name}`, exact: true }).click(); await page.getByRole("button", { name: "ยืนยันเก็บบัญชี", exact: true }).click();
    expect((await awaitProof(unknown.committed, "response-loss commit")).status).toBe(200); unknown.release();
    await expect(page.getByText(/ยังยืนยันผลไม่ได้/)).toBeVisible();
    await fixture.route(page, "**/api/accounts/management", (route) => route.abort("failed"));
    await page.getByRole("button", { name: "ตรวจสถานะบัญชี", exact: true }).click(); await expect(page.getByRole("button", { name: "ยืนยันเก็บบัญชี", exact: true })).toBeDisabled();
    await page.unroute("**/api/accounts/management");
    await page.getByRole("button", { name: "ตรวจสถานะบัญชี", exact: true }).click();
    await expect(page.getByRole("button", { name: "ใช้ข้อมูลล่าสุดเพื่อตัดสินใจใหม่", exact: true })).toBeVisible();
    expect(unknown.attempts).toHaveLength(1); await fixture.screenshot(page, "TC7-unknown-latest");
    await page.getByRole("button", { name: "ยกเลิก", exact: true }).click();
    fixture.expected.set(collision.id, { id: collision.id, balanceMinor: "0", version: 2, archived: true });
    fixture.record("TC7.committed-response-loss", { committed: 200, mutationRequests: 1, noReplay: true });
    fixture.record("TC7.failed-latest", { retryWasReadOnly: true, blockedUntilCurrent: true }, "controlled-network");
  } finally { await unknown.close(); }
  const malformed = await fixture.account(page, "protocol", "0"); await page.reload();
  const corrupt = await fixture.hold(page, `/api/accounts/${malformed.id}/archive`, "protocol");
  try {
    await page.getByRole("button", { name: `เก็บบัญชี ${malformed.name}`, exact: true }).click(); await page.getByRole("button", { name: "ยืนยันเก็บบัญชี", exact: true }).click();
    expect((await awaitProof(corrupt.committed, "protocol-fault commit")).status).toBe(200); corrupt.release(); await expect(page.getByText(/ยังยืนยันผลไม่ได้/)).toBeVisible();
    await page.getByRole("button", { name: "ตรวจสถานะบัญชี", exact: true }).click(); await expect(page.getByRole("button", { name: "ใช้ข้อมูลล่าสุดเพื่อตัดสินใจใหม่", exact: true })).toBeVisible();
    expect(corrupt.attempts).toHaveLength(1); await page.getByRole("button", { name: "ยกเลิก", exact: true }).click();
    fixture.expected.set(malformed.id, { id: malformed.id, balanceMinor: "0", version: 2, archived: true }); fixture.record("TC7.protocol-response", { forwardedRealCommit: 200, malformedDelivery: true, latestRequired: true, noReplay: true }, "controlled-network");
  } finally { await corrupt.close(); }
  const browser = page.context().browser(); ensure(browser, "browser available");
  const second = await browser.newContext({ baseURL: fixture.target.origin, ignoreHTTPSErrors: true, storageState: await page.context().storageState(), timezoneId: "Asia/Bangkok" });
  fixture.ownContext(second);
  const remote = await second.newPage(); await fixture.observe(remote); await remote.goto("/settings/accounts");
  try {
    await page.reload(); await page.getByRole("button", { name: `แก้ไข ${base.name}`, exact: true }).click();
    await page.getByLabel("ชื่อบัญชี", { exact: true }).fill(`${fixture.marker} local draft`);
    const remoteName = `${fixture.marker} remote`;
    expect((await fixture.send(remote, { method: "PATCH", path: `/api/accounts/${base.id}`, body: { version: 1, name: remoteName, type: base.type, openingBalanceMinor: "0", trackingStartDate: base.trackingStartDate } })).status).toBe(200);
    fixture.expected.set(base.id, { id: base.id, balanceMinor: "0", version: 2, archived: false });
    const staleResponse = page.waitForResponse((response) => new URL(response.url()).pathname === `/api/accounts/${base.id}` && response.request().method() === "PATCH");
    await page.getByRole("button", { name: "บันทึกการแก้ไข", exact: true }).click(); expect((await staleResponse).status()).toBe(409);
    await expect(page.getByLabel("ชื่อบัญชี", { exact: true })).toHaveValue(`${fixture.marker} local draft`);
    await page.getByRole("button", { name: "ตรวจสถานะบัญชี", exact: true }).click();
    await expect(page.getByLabel("ชื่อบัญชี", { exact: true })).toHaveValue(`${fixture.marker} local draft`);
    await page.getByRole("button", { name: "โหลดข้อมูลล่าสุด", exact: true }).click(); await expect(page.getByLabel("ชื่อบัญชี", { exact: true })).toHaveValue(remoteName);
    await page.getByLabel("ชื่อบัญชี", { exact: true }).fill(""); await page.getByRole("button", { name: "บันทึกการแก้ไข", exact: true }).click();
    await expect(page.getByLabel("ชื่อบัญชี", { exact: true })).toBeFocused();
    await page.getByLabel("ชื่อบัญชี", { exact: true }).fill(remoteName); await page.getByRole("button", { name: "บันทึกการแก้ไข", exact: true }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0); fixture.expected.set(base.id, { id: base.id, balanceMinor: "0", version: 3, archived: false }); base = { ...base, name: remoteName, version: 3 };
    fixture.record("TC5.version-validation-draft", { staleStatus: 409, preservedRawDraft: true, explicitLoad: true, invalidFieldFocused: true });
    await page.getByRole("button", { name: `แก้ไข ${base.name}`, exact: true }).click(); await page.getByLabel("ชื่อบัญชี", { exact: true }).fill(`${fixture.marker} external archive draft`);
    expect((await fixture.send(remote, { method: "POST", path: `/api/accounts/${base.id}/archive`, body: { version: 3, acknowledgedBalanceMinor: "0" } })).status).toBe(200);
    fixture.expected.set(base.id, { id: base.id, balanceMinor: "0", version: 4, archived: true });
    await page.getByRole("button", { name: "บันทึกการแก้ไข", exact: true }).click(); await page.getByRole("button", { name: "ตรวจสถานะบัญชี", exact: true }).click();
    await expect(page.getByLabel("ชื่อบัญชี", { exact: true })).toHaveValue(`${fixture.marker} external archive draft`); await expect(page.getByText(new RegExp(`${remoteName} · เก็บไว้`))).toBeVisible();
    await page.getByRole("button", { name: "โหลดข้อมูลล่าสุด", exact: true }).click(); await expect(page.getByLabel("ยอดตั้งต้น (บาท)")).toBeDisabled(); await page.getByRole("button", { name: "ปิด", exact: true }).click();
    await fixture.uiAction(page, base, "unarchive"); base = { ...base, version: 5 };
    const doomed = await fixture.account(page, "external delete", "0"); await page.reload(); await page.getByRole("button", { name: `แก้ไข ${doomed.name}`, exact: true }).click();
    await page.getByLabel("ชื่อบัญชี", { exact: true }).fill(`${fixture.marker} deleted draft`);
    expect((await fixture.send(remote, { method: "DELETE", path: `/api/accounts/${doomed.id}`, body: { version: 1 } })).status).toBe(204); fixture.expected.delete(doomed.id);
    await page.getByRole("button", { name: "บันทึกการแก้ไข", exact: true }).click(); await page.getByRole("button", { name: "ตรวจสถานะบัญชี", exact: true }).click();
    await expect(page.getByText("ไม่พบบัญชีในข้อมูลล่าสุด", { exact: true })).toBeVisible(); await expect(page.getByLabel("ชื่อบัญชี", { exact: true })).toHaveValue(`${fixture.marker} deleted draft`);
    await page.getByRole("button", { name: "รับทราบข้อมูลล่าสุด", exact: true }).click(); fixture.record("TC6.external-lifecycle", { actualArchive: 200, actualDelete: 204, draftPreserved: true, archivedAndAbsentDistinguished: true });
    await verifyRetainedIntents(fixture, page, remote, category);
    await verifyHistory(fixture, page, category, base, positive, negative, income);
    await verifyActiveOptions(fixture, page, [positive, negative, collision]);
    const stale = await fixture.account(remote, "stale new form", "0");
    await page.goto("/transactions/new?type=income"); await chooseOption(page, page.getByLabel("บัญชีปลายทาง", { exact: true }), stale.id); await chooseOption(page, page.getByLabel("หมวดรายรับ", { exact: true }), category.income.id);
    await page.getByLabel("จำนวนเงิน (บาท)", { exact: true }).fill("1.00"); await page.getByLabel("หมายเหตุ (ไม่บังคับ)", { exact: true }).fill(`${fixture.marker} stale raw draft`);
    expect((await fixture.send(remote, { method: "POST", path: `/api/accounts/${stale.id}/archive`, body: { version: 1, acknowledgedBalanceMinor: "0" } })).status).toBe(200);
    fixture.expected.set(stale.id, { id: stale.id, balanceMinor: "0", version: 2, archived: true });
    const rejected = page.waitForResponse((response) => response.url().endsWith("/api/transactions/income") && response.request().method() === "POST"); await page.getByRole("button", { name: "บันทึกรายรับ", exact: true }).click(); expect((await rejected).status()).toBe(422);
    await expect(page.getByLabel("หมายเหตุ (ไม่บังคับ)", { exact: true })).toHaveValue(`${fixture.marker} stale raw draft`);
    expect(fixture.sql(`SELECT count(*) FROM transactions WHERE user_id=${literal(fixture.owner ?? "")} AND note=${literal(`${fixture.marker} stale raw draft`)};`)).toBe("0");
    fixture.record("TC9.stale-unsubmitted", { actualArchive: 200, actualCreateRejected: 422, rawDraftPreserved: true, rows: 0 });
    await verifyReadAdmission(fixture, page, remote, base);
    await verifyLateSession(fixture, page, remote, base);
    fixture.record("TC8.actual-generated-contracts", { flatManagedFields: true, permanentDeleteStatus: 204, targetIdentityValidated: true });
  } finally { await second.close(); }
}

async function verifyRetainedIntents(fixture: LifecycleFixture, page: Page, remote: Page, category: Categories) {
  for (const kind of ["income", "reconciliation"] as const) {
    const account = await fixture.account(remote, `retained ${kind}`, "0");
    const note = `${fixture.marker} retained ${kind}`;
    await page.goto(kind === "income" ? "/transactions/new?type=income" : `/reconciliation?accountId=${account.id}`);
    if (kind === "income") { await chooseOption(page, page.getByLabel("บัญชีปลายทาง", { exact: true }), account.id); await chooseOption(page, page.getByLabel("หมวดรายรับ", { exact: true }), category.income.id); await page.getByLabel("จำนวนเงิน (บาท)", { exact: true }).fill("1.25"); await page.getByLabel("หมายเหตุ (ไม่บังคับ)", { exact: true }).fill(note); }
    else { await page.getByLabel("ยอดเงินจริง (บาท)", { exact: true }).fill("2.00"); await page.getByLabel("เหตุผล", { exact: true }).fill(note); }
    const selectedAccount = page.getByLabel(kind === "income" ? "บัญชีปลายทาง" : "บัญชี", { exact: true });
    const selectedLabel = await selectedAccount.textContent(); ensure(selectedLabel, "retained selected label");
    const path = kind === "income" ? "/api/transactions/income" : `/api/accounts/${account.id}/reconciliations`;
    const held = await fixture.hold(page, path, "loss");
    try {
      await page.getByRole("button", { name: kind === "income" ? "บันทึกรายรับ" : "บันทึกยอดจริง", exact: true }).click(); const original = await awaitProof(held.committed, `retained ${kind} commit`); expect(original.status).toBe(201); held.release();
      await expect(page.getByRole("button", { name: kind === "income" ? "ตรวจผล / ลองอีกครั้ง" : "ตรวจผล / ลองอีกครั้งด้วยคำขอเดิม", exact: true })).toBeVisible();
      const navigation = page.getByRole("navigation", { name: "เมนูหลัก", exact: true });
      const timeOrigin = await page.evaluate(() => performance.timeOrigin);
      if (kind === "income") { await navigation.getByRole("link", { name: "ตั้งค่า", exact: true }).click(); await page.locator('a[href="/settings/accounts"]').click(); }
      else await page.getByRole("link", { name: "กลับหน้าบัญชี", exact: true }).click();
      const balance = kind === "income" ? "125" : "200";
      expect((await fixture.send(remote, { method: "POST", path: `/api/accounts/${account.id}/archive`, body: { version: 1, acknowledgedBalanceMinor: balance } })).status).toBe(200);
      fixture.expected.set(account.id, { id: account.id, balanceMinor: balance, version: 2, archived: true });
      if (kind === "income") await navigation.getByRole("link", { name: "เพิ่มรายการ", exact: true }).click();
      else {
        const destination = (await fixture.management(remote)).accounts.find((item) => !item.archived && item.id !== account.id); ensure(destination, "active Reconciliation return route");
        await page.locator(`a[href="/reconciliation?accountId=${destination.id}"]`).click();
      }
      await expect(page).toHaveURL(kind === "income" ? /\/transactions\/new(?:\?|$)/ : /\/reconciliation\?accountId=/);
      await expect(selectedAccount).toHaveText(selectedLabel); await expect(selectedAccount).toBeDisabled();
      expect(await page.evaluate(() => performance.timeOrigin)).toBe(timeOrigin);
      const active = z.array(z.object({ id: z.string() })).parse(await fixture.read(remote, "/api/accounts"));
      expect(active.some((item) => item.id === account.id)).toBe(false);
      const replay = page.waitForResponse((response) => new URL(response.url()).pathname === path && response.request().method() === "POST");
      await page.getByRole("button", { name: kind === "income" ? "ตรวจผล / ลองอีกครั้ง" : "ตรวจผล / ลองอีกครั้งด้วยคำขอเดิม", exact: true }).click();
      const repeated = await replay; expect(repeated.status()).toBe(201); expect(await repeated.json()).toEqual(original.payload);
      await expect(page.getByText(kind === "income" ? "บันทึกรายรับแล้ว" : "ปรับยอดสำเร็จ", { exact: true })).toBeVisible();
      expect(held.attempts).toHaveLength(2); expect(held.attempts[1].key).toBe(held.attempts[0].key); expect(held.attempts[1].body).toEqual(held.attempts[0].body);
      expect(fixture.sql(`SELECT count(*) FROM transactions WHERE user_id=${literal(fixture.owner ?? "")} AND note=${literal(note)};`)).toBe("1");
      fixture.record(`TC10.retained-${kind}`, { realCommit: true, spaLifetimePreserved: true, explicitReturnLink: true, sameKey: true, sameBody: true, selectedLabelFrozen: true, selectionLocked: true, removedFromCurrentActiveOptions: true, immutableReceipt: true, rows: 1, bodyHash: hash(JSON.stringify(held.attempts[0].body)), keyHash: hash(held.attempts[0].key ?? "") });
    } finally { await held.close(); }
  }
  await fixture.assertMoney(page, "฿13.25");
}

async function verifyActiveOptions(fixture: LifecycleFixture, page: Page, archived: ManagedAccountResponse[]) {
  const fixtures = [
    { path: "/transactions/new?type=income", field: "บัญชีปลายทาง" }, { path: "/transactions/new?type=expense", field: "บัญชีต้นทาง" },
    { path: "/transactions/new?type=transfer", field: "บัญชีต้นทาง" }, { path: "/transactions/new?type=transfer", field: "บัญชีปลายทาง" }, { path: `/reconciliation?accountId=${archived[0].id}`, field: "บัญชี" },
  ];
  for (const item of fixtures) {
    await page.goto(item.path); const field = page.getByLabel(item.field, { exact: true }); await expect(field).toBeEnabled(); await field.click();
    for (const account of archived) await expect(page.getByRole("option").and(page.locator(`[data-value="${account.id}"]`))).toHaveCount(0);
    await page.keyboard.press("Escape");
    fixture.record(`TC9.options.${item.field}.${item.path.split("?")[1]}`, { archivedAbsent: true, deepLinkChecked: item.path.startsWith("/reconciliation") });
  }
  const active = z.array(z.object({ id: z.string() })).parse(await fixture.read(page, "/api/accounts"));
  for (const kind of ["income", "expense", "transfer"] as const) {
    const preferences = z.object({ lastAccountId: z.string().nullable() }).parse(await fixture.read(page, `/api/transactions/form-preferences?type=${kind}`));
    expect(preferences.lastAccountId === null || active.some((account) => account.id === preferences.lastAccountId)).toBe(true);
  }
  await page.goto("/onboarding"); await expect(page).toHaveURL(`${fixture.target.origin}/`);
  fixture.record("TC13.active-gate-preferences", { allHintsActiveOrNull: true, completedGateRedirects: true });
}

async function verifyHistory(fixture: LifecycleFixture, page: Page, category: Categories, base: ManagedAccountResponse, positive: ManagedAccountResponse, otherArchived: ManagedAccountResponse, originalIncome: TransactionDetailResponse) {
  const at = new Date().toISOString();
  const expense = await fixture.send(page, { method: "POST", path: "/api/transactions/expense", key: randomUUID(), body: { sourceAccountId: positive.id, categoryId: category.expense.id, amountMinor: "100", occurredAt: at, note: `${fixture.marker} history expense` } });
  const transfer = await fixture.send(page, { method: "POST", path: "/api/transactions/transfer", key: randomUUID(), body: { sourceAccountId: positive.id, destinationAccountId: base.id, amountMinor: "50", occurredAt: at, note: `${fixture.marker} history transfer` } });
  ensure(expense.status === 201 && isExpenseResponse(expense.payload) && transfer.status === 201 && isTransferResponse(transfer.payload), "historical fixture transaction receipts");
  const adjusted = await fixture.send(page, { method: "POST", path: `/api/accounts/${positive.id}/reconciliations`, key: randomUUID(), body: { actualBalanceMinor: "1400", occurredAt: new Date().toISOString(), reason: `${fixture.marker} history adjustment` } });
  const adjustment = z.object({ status: z.literal("created"), adjustment: z.object({ id: z.string(), version: z.literal(1) }), differenceMinor: z.literal("50") }).parse(adjusted.payload);
  fixture.expected.set(positive.id, { id: positive.id, balanceMinor: "1400", version: 3, archived: false }); fixture.expected.set(base.id, { id: base.id, balanceMinor: "50", version: 5, archived: false });
  await fixture.uiAction(page, positive, "archive");
  await page.goto(`/transactions/${expense.payload.id}/edit?returnTo=%2Ftransactions`);
  await expect(page.getByLabel("บัญชีต้นทาง", { exact: true })).toContainText(positive.name);
  await page.getByLabel("บัญชีต้นทาง", { exact: true }).click();
  await expect(page.getByRole("option").and(page.locator(`[data-value="${positive.id}"]`))).toBeVisible();
  await expect(page.getByRole("option").and(page.locator(`[data-value="${otherArchived.id}"]`))).toHaveCount(0);
  await page.keyboard.press("Escape");
  const expenseNote = `${fixture.marker} archived expense edited`;
  await page.getByLabel("หมายเหตุ (ไม่บังคับ)", { exact: true }).fill(expenseNote);
  const expenseID = expense.payload.id;
  const expenseSaved = page.waitForResponse((response) => response.url().endsWith(`/api/transactions/${expenseID}`) && response.request().method() === "PATCH");
  await page.getByRole("button", { name: "บันทึกการแก้ไข", exact: true }).click(); expect((await expenseSaved).status()).toBe(200);
  await page.goto(`/transactions?accountId=${positive.id}`);
  const archivedRow = page.getByRole("listitem").filter({ hasText: expenseNote }); await expect(archivedRow).toContainText(`${positive.name} (เก็บถาวร)`);
  await page.getByLabel("บัญชี", { exact: true }).click();
  await expect(page.getByRole("option").and(page.locator(`[data-value="${positive.id}"]`))).toContainText("เก็บถาวร"); await page.keyboard.press("Escape");
  await page.goto("/transactions/new?type=income");
  await expect(page.getByRole("region", { name: "รายการล่าสุด", exact: true }).getByRole("listitem").filter({ hasText: expenseNote })).toContainText(positive.name);
  await page.goto(`/transactions/${originalIncome.id}/edit?returnTo=%2Ftransactions`); await expect(page.getByLabel("บัญชีปลายทาง", { exact: true })).toContainText(positive.name);
  await page.getByLabel("บัญชีปลายทาง", { exact: true }).click(); await expect(page.getByRole("option").and(page.locator(`[data-value="${positive.id}"]`))).toBeVisible(); await expect(page.getByRole("option").and(page.locator(`[data-value="${otherArchived.id}"]`))).toHaveCount(0); await page.keyboard.press("Escape");
  await page.getByLabel("หมายเหตุ (ไม่บังคับ)", { exact: true }).fill(`${fixture.marker} original edited`);
  const incomeEdited = page.waitForResponse((response) => new URL(response.url()).pathname === `/api/transactions/${originalIncome.id}` && response.request().method() === "PATCH");
  await page.getByRole("button", { name: "บันทึกการแก้ไข", exact: true }).click(); expect((await incomeEdited).status()).toBe(200);
  await expect(page).toHaveURL(/\/transactions(?:\?|$)/);
  await page.goto(`/transactions/${transfer.payload.id}/edit?returnTo=%2Ftransactions`);
  await chooseOption(page, page.getByLabel("บัญชีต้นทาง", { exact: true }), base.id); await chooseOption(page, page.getByLabel("บัญชีปลายทาง", { exact: true }), positive.id);
  const transferID = transfer.payload.id;
  const swap = page.waitForResponse((response) => response.url().endsWith(`/api/transactions/${transferID}`) && response.request().method() === "PATCH");
  await page.getByRole("button", { name: "บันทึกการแก้ไข", exact: true }).click(); expect((await swap).status()).toBe(200);
  fixture.expected.set(positive.id, { id: positive.id, balanceMinor: "1500", version: 4, archived: true }); fixture.expected.set(base.id, { id: base.id, balanceMinor: "-50", version: 5, archived: false });
  await page.goto(`/transactions/${originalIncome.id}/edit?returnTo=%2Ftransactions`); await chooseOption(page, page.getByLabel("บัญชีปลายทาง", { exact: true }), base.id);
  const incomeReplacement = page.waitForResponse((response) => new URL(response.url()).pathname === `/api/transactions/${originalIncome.id}` && response.request().method() === "PATCH");
  await page.getByRole("button", { name: "บันทึกการแก้ไข", exact: true }).click(); expect((await incomeReplacement).status()).toBe(200);
  fixture.expected.set(positive.id, { id: positive.id, balanceMinor: "1000", version: 4, archived: true }); fixture.expected.set(base.id, { id: base.id, balanceMinor: "450", version: 5, archived: false });
  await page.goto(`/transactions/${adjustment.adjustment.id}/edit?returnTo=%2Ftransactions`); await expect(page.getByRole("heading", { name: "แก้เหตุผล Adjustment", exact: true })).toBeVisible();
  await page.getByLabel("เหตุผล", { exact: true }).fill(`${fixture.marker} archived reason updated`);
  const reason = page.waitForResponse((response) => response.url().endsWith(`/api/transactions/${adjustment.adjustment.id}/adjustment-reason`) && response.request().method() === "PATCH");
  await page.getByRole("button", { name: "บันทึกเหตุผล", exact: true }).click(); expect((await reason).status()).toBe(200);
  const ids = [originalIncome.id, expense.payload.id, transfer.payload.id, adjustment.adjustment.id];
  for (const id of ids) {
    const detail = await fixture.read(page, `/api/transactions/${id}`); ensure(isTransactionDetail(detail), "history detail");
    await page.goto(`/transactions?search=${encodeURIComponent(detail.note ?? fixture.marker)}`);
    const row = page.getByRole("listitem").filter({ hasText: detail.note ?? fixture.marker }); await expect(row).toHaveCount(1);
    await row.getByRole("button", { name: /^ลบรายการ/ }).click();
    const deleting = page.waitForResponse((response) => new URL(response.url()).pathname === `/api/transactions/${id}` && response.request().method() === "DELETE");
    await page.getByRole("button", { name: "ยืนยันลบ", exact: true }).click(); expect((await deleting).status()).toBe(200);
    const undo = page.locator(`button[aria-describedby="undo-summary-${id}"]`); await expect(undo).toBeVisible();
    const undoing = page.waitForResponse((response) => new URL(response.url()).pathname === "/api/transactions/undo" && response.request().method() === "POST");
    await undo.click(); expect((await undoing).status()).toBe(200);
    await expect(row).toHaveCount(1); const restored = await fixture.read(page, `/api/transactions/${id}`); ensure(isTransactionDetail(restored), "restored detail"); expect(restored.version).toBe(detail.version + 2);
  }
  await fixture.assertMoney(page, "฿12.75");
  fixture.record("TC11.historical-references", { originalArchivedAllowed: true, otherArchivedAbsent: true, transferRoleSwap: true, activeReplacement: true, adjustmentReasonOnly: true, deleteUndoTypes: 4 });
}

async function verifyReadAdmission(fixture: LifecycleFixture, page: Page, remote: Page, base: ManagedAccountResponse) {
  await page.goto("/settings/accounts");
  const oldSnapshot = await fixture.management(page); const target = resolveAPIRequestTarget(fixture.target.origin);
  let release!: () => void;
  const held = new Promise<void>((yes) => { release = yes; }), started = proofSignal<void>(); let reads = 0;
  fixture.retainRelease(release);
  await fixture.route(page, "**/api/accounts/management", async (route) => {
    const first = ++reads === 1;
    try {
      const headers = await route.request().allHeaders(); const response = await route.fetch({ timeout: 10_000, url: `${target.baseURL}/api/accounts/management`, headers: { ...headers, Host: target.host } });
      if (first) { started.resolve(); await held; await route.fulfill({ response, json: oldSnapshot }); } else await route.fulfill({ response });
    } catch (error) { if (first) started.reject(error); if (!page.isClosed()) throw error; }
  });
  try {
    await page.getByRole("button", { name: "ตรวจรายการล่าสุด", exact: true }).click(); await awaitProof(started.promise, "external management read start");
    expect((await fixture.send(remote, { method: "POST", path: `/api/accounts/${base.id}/archive`, body: { version: 5, acknowledgedBalanceMinor: "450" } })).status).toBe(200);
    release(); await expect(page.getByRole("button", { name: `เก็บบัญชี ${base.name}`, exact: true })).toBeVisible();
    await page.getByRole("button", { name: `เก็บบัญชี ${base.name}`, exact: true }).click(); await page.getByRole("button", { name: "ยืนยันเก็บบัญชี", exact: true }).click();
    await page.getByRole("button", { name: "ตรวจสถานะบัญชี", exact: true }).click(); await expect(page.getByRole("button", { name: "ใช้ข้อมูลล่าสุดเพื่อตัดสินใจใหม่", exact: true })).toBeVisible();
    await page.getByRole("button", { name: "ยกเลิก", exact: true }).click();
    fixture.expected.set(base.id, { id: base.id, balanceMinor: "450", version: 6, archived: true });
    fixture.record("TC13.external-read-fence", { staleForwardedRead: true, actualBackendConflict: true, latestRequired: true, postFenceReadCount: reads });
  } finally { release(); try { if (!page.isClosed()) await page.unroute("**/api/accounts/management"); } catch (error) { if (!page.isClosed()) throw error; } }
  await verifySharedRevisionFence(fixture, page, remote);
  await page.goto("/");
  await fixture.route(page, "**/api/accounts/management", (route) => route.abort("failed"));
  await page.getByRole("navigation", { name: "เมนูหลัก", exact: true }).getByRole("link", { name: "ตั้งค่า", exact: true }).click(); await page.locator('a[href="/settings/accounts"]').click();
  await page.getByRole("button", { name: "ตรวจรายการล่าสุด", exact: true }).click(); await expect(page.getByText(/โหลดบัญชีและยอดล่าสุดไม่ได้/)).toBeVisible(); await page.unroute("**/api/accounts/management"); await page.getByRole("button", { name: "ตรวจรายการล่าสุด", exact: true }).click();
  fixture.record("TC12.read-failure-retry", { accountsErrorVisible: true, retryReadRequested: true, oldBalancesEvidence: "source/component" }, "controlled-network");
}

async function verifySharedRevisionFence(fixture: LifecycleFixture, page: Page, remote: Page) {
  const current = (await fixture.management(remote)).accounts;
  const active = current.find((item) => !item.archived); ensure(active, "active account for revision probe");
  const categories = z.array(z.object({ id: z.string() })).parse(await fixture.read(remote, "/api/categories/income")); ensure(categories[0], "revision category");
  const note = `${fixture.marker} shared revision`;
  const created = await fixture.send(remote, { method: "POST", path: "/api/transactions/income", key: randomUUID(), body: { destinationAccountId: active.id, categoryId: categories[0].id, amountMinor: "1", occurredAt: new Date().toISOString(), note } });
  ensure(created.status === 201 && isIncomeResponse(created.payload), "revision income receipt"); const id = created.payload.id;
  for (const destination of ["accounts", "dashboard"] as const) {
    await page.goto(`/transactions?search=${encodeURIComponent(note)}`); const row = page.getByRole("listitem").filter({ hasText: note });
    await row.getByRole("button", { name: /^ลบรายการ/ }).click(); await page.getByRole("button", { name: "ยืนยันลบ", exact: true }).click();
    const undo = page.locator(`button[aria-describedby="undo-summary-${id}"]`); await expect(undo).toBeVisible();
    if (destination === "accounts") { await page.getByRole("navigation", { name: "เมนูหลัก", exact: true }).getByRole("link", { name: "ตั้งค่า", exact: true }).click(); await page.locator('a[href="/settings/accounts"]').click(); }
    else await page.getByRole("navigation", { name: "เมนูหลัก", exact: true }).getByRole("link", { name: "หน้าแรก", exact: true }).click();
    if (destination === "accounts") {
      const target = resolveAPIRequestTarget(fixture.target.origin); let release!: () => void;
      const delivered = proofSignal<void>();
      const held = new Promise<void>((yes) => { release = yes; }), started = proofSignal<void>(); let count = 0;
      fixture.retainRelease(release);
      await fixture.route(page, "**/api/accounts/management", async (route) => {
        const first = ++count === 1;
        try {
          const headers = await route.request().allHeaders(); const response = await route.fetch({ timeout: 10_000, url: `${target.baseURL}/api/accounts/management`, headers: { ...headers, Host: target.host } });
          if (first) { started.resolve(); await held; } await route.fulfill({ response }); if (first) delivered.resolve();
        } catch (error) { if (first) { started.reject(error); delivered.reject(error); } if (!page.isClosed()) throw error; }
      });
      try {
        await page.getByRole("button", { name: "ตรวจรายการล่าสุด", exact: true }).click(); await awaitProof(started.promise, "shared revision read start");
        const [undone] = await Promise.all([page.waitForResponse((response) => new URL(response.url()).pathname === "/api/transactions/undo" && response.request().method() === "POST", { timeout: 10_000 }), undo.click()]);
        expect(undone.status()).toBe(200);
        await expect.poll(() => count).toBeGreaterThanOrEqual(2); release(); await awaitProof(delivered.promise, "old management response delivery");
        const before = fixture.expected.get(active.id); ensure(before, "revision expected account");
        expect(before.balanceMinor).toBe("0"); fixture.expected.set(active.id, { ...before, balanceMinor: "1" });
        await expect(page.getByRole("region", { name: "บัญชีที่ใช้งาน", exact: true })).toContainText(active.name);
        const card = page.locator('[data-slot="card"]').filter({ has: page.getByRole("heading", { name: active.name, exact: true }) });
        await expect(card.getByText("ยอดคงเหลือ: ฿0.01", { exact: true })).toBeVisible();
        assertLiteralAccounts([...fixture.expected.values()], (await fixture.management(remote)).accounts);
        fixture.record("TC13.shared-revision-pre-fence-read", { forwardedOldRead: true, realUndoRevision: true, readCount: count, oldReadRejected: true });
      } finally { release(); try { if (!page.isClosed()) await page.unroute("**/api/accounts/management"); } catch (error) { if (!page.isClosed()) throw error; } }
    } else {
      await fixture.route(page, "**/api/accounts/management", (route) => route.abort("failed"));
      const [undone] = await Promise.all([page.waitForResponse((response) => new URL(response.url()).pathname === "/api/transactions/undo" && response.request().method() === "POST", { timeout: 10_000 }), undo.click()]);
      expect(undone.status()).toBe(200);
      await expect(page.getByText("โหลดยอดปัจจุบันไม่ได้", { exact: true })).toBeVisible(); await expect(page.getByLabel(/^ยอดเงินรวม /)).toHaveCount(0);
      await page.unroute("**/api/accounts/management"); await page.getByRole("button", { name: "โหลดอีกครั้ง", exact: true }).click();
      await expect(page.getByLabel(/^ยอดเงินรวม /)).toBeVisible(); fixture.record("TC12.dashboard-failed-read", { realUndoTriggeredRead: true, failedReadHidesTotal: true, explicitRetry: true }, "controlled-network");
    }
  }
}

async function verifyLateSession(fixture: LifecycleFixture, page: Page, remote: Page, base: ManagedAccountResponse) {
  await page.reload();
  const hold = await fixture.hold(page, `/api/accounts/${base.id}/unarchive`, "hold");
  try {
    await page.getByRole("button", { name: `นำกลับมาใช้งาน ${base.name}`, exact: true }).click(); await page.getByRole("button", { name: "ยืนยันนำกลับมาใช้งาน", exact: true }).click();
    expect((await awaitProof(hold.committed, "late-session Unarchive commit")).status).toBe(200); fixture.expected.set(base.id, { id: base.id, balanceMinor: "450", version: 7, archived: false });
    expect((await fixture.send(remote, { method: "POST", path: "/api/auth/logout", body: {} })).status).toBe(204);
    const expired = page.waitForResponse((response) => new URL(response.url()).pathname === "/api/auth/logout" && response.request().method() === "POST", { timeout: 10_000 });
    await page.locator('button[aria-label="ออกจากระบบ"]').evaluate((button: HTMLButtonElement) => button.click());
    expect((await expired).status()).toBe(204); await expect(page).toHaveURL(/\/login$/);
    const sessionStatus = await awaitProof(page.evaluate(async () => (await fetch("/api/auth/session", { cache: "no-store", signal: AbortSignal.timeout(10_000) })).status), "expired session read");
    expect(sessionStatus).toBe(401);
    hold.release(); await expect(page.getByRole("alertdialog")).toHaveCount(0); await expect(page.getByText("นำบัญชีกลับมาใช้งานแล้ว", { exact: true })).toHaveCount(0);
    fixture.record("TC7.late-session", { actualLogout: true, logoutStatus: 204, actualUnauthorized: sessionStatus, nativeClickDuringModal: true, heldCommittedResponse: true, stateNotRevived: true }, "controlled-browser");
  } finally { await hold.close(); }
}
