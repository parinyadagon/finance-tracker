import { createHash, randomUUID } from "node:crypto";
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { get } from "node:https";
import { expect, type Browser, type BrowserContext, type Page, type Route, type TestInfo } from "@playwright/test";
import { z } from "zod";
import { isManagedCategories, isManagedCategorySnapshot } from "@/lib/api/category";
import type { ManagedCategoryResponse } from "@/lib/api/generated/ledger";
import { resolveAPIRequestTarget } from "./request-target";

const root = resolve(process.cwd(), "../..");
const hash = (value: string) => createHash("sha256").update(value).digest("hex");
const quote = (value: string) => `'${value.replaceAll("'", "''")}'`;
const canonical = (path: string) => resolve(path).replaceAll("\\", "/").toLowerCase();
const targetSchema = z.object({ namespace: z.literal("FT19B"), runtimeRoot: z.string(), sourceCommit: z.string().regex(/^[a-f0-9]{40}$/), productionInputHash: z.string().regex(/^[a-f0-9]{64}$/), origin: z.literal("https://preview.finance-tracker.localhost"), project: z.literal("finance-tracker-backend"), configFile: z.string(), database: z.literal("finance_preview"), services: z.array(z.object({ service: z.string(), container: z.string(), image: z.string(), created: z.string() })) });
type Target = z.infer<typeof targetSchema>;
const resumeSchema = z.object({ namespace: z.literal("FT19B"), username: z.string().regex(/^par240_[a-f0-9]{16}$/), email: z.string(), password: z.string().min(12), owner: z.uuid(), markers: z.array(z.string().regex(/^B19[a-f0-9]{8}$/)).min(1), plannedAccounts: z.array(z.string()), baselineFingerprint: z.string().regex(/^[a-f0-9]{64}$/) });
type Wire = { status: number; payload: unknown };
type Mutation = { method: "POST" | "PATCH" | "DELETE"; path: string; body: unknown; key?: string };
type Check = { scenario: string; kind: "actual-http-db-browser" | "controlled-network" | "fixture-isolation"; facts: Record<string, string | number | boolean> };
type Deferred<T> = { promise: Promise<T>; resolve: (value: T) => void; reject: (error: unknown) => void };
function deferred<T>(): Deferred<T> { let resolve!: (value: T) => void, reject!: (error: unknown) => void; const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject }; }
export function ensure(value: unknown, message: string): asserts value { if (!value) throw new Error(`FT19B ${message}`); }
function run(command: string, args: string[], input?: string) { const result = spawnSync(command, args, { cwd: root, input, encoding: "utf8", timeout: 30_000, maxBuffer: 16 * 1024 * 1024 }); ensure(!result.error && result.status === 0, `${command} observation failed`); return result.stdout.trim(); }
function proofSourceHashes() {
  const paths = ["test/e2e/category-lifecycle.spec.ts", "test/e2e/category-lifecycle-fixture.ts", "test/e2e/category-lifecycle-journeys.ts", "tools/category-lifecycle-runtime.mjs"];
  return Object.fromEntries(paths.map((path) => [path, hash(readFileSync(resolve(root, "apps/frontend", path), "utf8"))]));
}

export class CategoryFixture {
  readonly runId = randomUUID();
  readonly marker = `B19${this.runId.slice(0, 8)}`;
  readonly username: string;
  readonly email: string;
  readonly password: string;
  readonly resuming: boolean;
  readonly output = resolve(root, ".audit/ft19b/runs", this.runId);
  readonly checks: Check[] = [];
  readonly screenshots: string[] = [];
  readonly writes: Mutation[] = [];
  readonly contexts = new Set<BrowserContext>();
  readonly pending = new Set<Promise<unknown>>();
  readonly plannedAccounts = new Set<string>();
  readonly markers = new Set([this.marker]);
  readonly sourceHashes = proofSourceHashes();
  owner?: string;
  private readonly database: string;
  private readonly baseline: string;
  constructor(readonly target: Target) {
    const resumeFile = process.env.FT19B_RESUME_FILE;
    const resume = resumeFile ? resumeSchema.parse(JSON.parse(readFileSync(resolve(resumeFile), "utf8"))) : undefined;
    this.resuming = Boolean(resume); this.username = resume?.username ?? `par240_${this.runId.replaceAll("-", "").slice(0, 16)}`;
    this.email = resume?.email ?? `${this.username}@example.com`; this.password = resume?.password ?? randomUUID();
    ensure(this.email === `${this.username}@example.com`, "resume email mismatch");
    ensure(canonical(target.runtimeRoot) === canonical(root), "runtime root mismatch");
    ensure(canonical(target.configFile) === canonical(resolve(root, "infra/compose.yaml")), "config mismatch");
    ensure(run("git", ["rev-parse", "HEAD"]) === target.sourceCommit, "commit mismatch");
    const currentFile = resolve(root, ".audit/ft19b", `private-source-${this.runId}.json`);
    run("node", ["apps/frontend/tools/category-lifecycle-runtime.mjs", "--capture", "--output", currentFile]);
    ensure(z.object({ productionInputHash: z.string() }).parse(JSON.parse(readFileSync(currentFile, "utf8"))).productionInputHash === target.productionInputHash, "production source mismatch");
    ensure(target.services.length === 4 && new Set(target.services.map((service) => service.service)).size === 4, "service count");
    for (const name of ["postgres-preview", "api-preview", "web-preview", "caddy"]) {
      const service = target.services.find((item) => item.service === name); ensure(service, "service missing");
      ensure(run("docker", ["ps", "--filter", `label=com.docker.compose.project=${target.project}`, "--filter", `label=com.docker.compose.service=${name}`, "--format", "{{.ID}}"]) === service.container, "container mismatch");
      ensure(run("docker", ["inspect", "--format", "{{.Image}}", service.container]) === service.image, "image mismatch");
      const labels = z.record(z.string(), z.string()).parse(JSON.parse(run("docker", ["inspect", "--format", "{{json .Config.Labels}}", service.container])));
      ensure(canonical(labels["com.docker.compose.project.working_dir"]) === canonical(resolve(root, "infra")) && canonical(labels["com.docker.compose.project.config_files"]) === canonical(target.configFile), "Compose owner mismatch");
    }
    const db = target.services.find((service) => service.service === "postgres-preview"); ensure(db, "database missing"); this.database = db.container;
    ensure(this.sql("SELECT current_database()||':'||current_schema();") === "finance_preview:public", "database mismatch");
    if (resume) { this.owner = resume.owner; for (const marker of resume.markers) this.markers.add(marker); for (const name of resume.plannedAccounts) this.plannedAccounts.add(name); this.assertOwnedScope(); }
    const observed = this.foreignFingerprint(); this.baseline = resume?.baselineFingerprint ?? observed;
    ensure(this.baseline === observed, "resume nonfixture fingerprint changed; retain state for inspection");
    mkdirSync(this.output, { recursive: true }); this.journal();
    this.record("fixture.resource-scope", { resumedOwner: this.resuming, priorOwnedAccounts: this.owner ? Number(this.sql(`SELECT count(*) FROM accounts WHERE user_id=${quote(this.owner)};`)) : 0, newMarkerForThisRun: true, foreignBaselineMatched: true }, "fixture-isolation");
  }
  sql(statement: string) { return run("docker", ["exec", "-i", this.database, "psql", "-X", "-qAt", "-U", "postgres", "-d", "finance_preview", "-v", "ON_ERROR_STOP=1"], `SET standard_conforming_strings=on;\n${statement}`); }
  private foreignFingerprint() {
    const where = this.owner ? ` WHERE user_id<>${quote(this.owner)}` : "";
    return hash(this.sql(`SELECT COALESCE(jsonb_agg(x ORDER BY key),'[]') FROM (SELECT 'a:'||id AS key,to_jsonb(a) AS value FROM accounts a${where} UNION ALL SELECT 'c:'||id,to_jsonb(c) FROM categories c${where} UNION ALL SELECT 't:'||id,to_jsonb(t) FROM transactions t${where}) x;`));
  }
  financialFingerprint() { ensure(this.owner, "owner missing"); return hash(this.sql(`SELECT jsonb_build_object('accounts',(SELECT COALESCE(jsonb_agg(to_jsonb(a) ORDER BY id),'[]') FROM accounts a WHERE user_id=${quote(this.owner)}),'transactions',(SELECT COALESCE(jsonb_agg(to_jsonb(t) ORDER BY id),'[]') FROM transactions t WHERE user_id=${quote(this.owner)}));`)); }
  track<T>(promise: Promise<T>): Promise<T> { this.pending.add(promise); void promise.then(() => this.pending.delete(promise), () => this.pending.delete(promise)); return promise; }
  journal() { writeFileSync(resolve(this.output, "private-manifest.json"), JSON.stringify({ namespace: "FT19B", runId: this.runId, username: this.username, email: this.email, password: this.password, owner: this.owner, markers: [...this.markers], baselineFingerprint: this.baseline, writes: this.writes, plannedAccounts: [...this.plannedAccounts] }, null, 2), { mode: 0o600 }); }
  record(scenario: string, facts: Check["facts"], kind: Check["kind"] = "actual-http-db-browser") { this.checks.push({ scenario, kind, facts }); writeFileSync(resolve(this.output, "progress.json"), JSON.stringify({ namespace: "FT19B", checks: this.checks }, null, 2)); }
  quota() {
    const api = this.target.services.find((service) => service.service === "api-preview"); ensure(api, "API service missing");
    const environment = z.array(z.string()).parse(JSON.parse(run("docker", ["inspect", "--format", "{{json .Config.Env}}", api.container])));
    ensure(["AUTH_SIGNUP_RATE_LIMIT_ATTEMPTS=5", "AUTH_SIGNUP_RATE_LIMIT_WINDOW=1h", "AUTH_LOGIN_IP_RATE_LIMIT_ATTEMPTS=20", "AUTH_LOGIN_IP_RATE_LIMIT_WINDOW=15m", "AUTH_LOGIN_ACCOUNT_RATE_LIMIT_ATTEMPTS=5", "AUTH_LOGIN_ACCOUNT_RATE_LIMIT_WINDOW=15m"].every((setting) => environment.includes(setting)), "unexpected quota configuration; no overrides applied");
    const values = z.object({ signup: z.number(), login: z.number() }).parse(JSON.parse(this.sql("SELECT jsonb_build_object('signup',COALESCE((SELECT max(n) FROM (SELECT count(*) n FROM auth_rate_limit_attempts WHERE scope='signup_ip' AND expires_at>now() GROUP BY key_hash) x),0),'login',COALESCE((SELECT max(n) FROM (SELECT count(*) n FROM auth_rate_limit_attempts WHERE scope='login_ip' AND expires_at>now() GROUP BY key_hash) x),0));")));
    ensure((this.resuming || values.signup < 5) && values.login <= (this.resuming ? 18 : 19), "insufficient existing quota; no counters changed"); this.record("fixture.quota", { signupRemainingConservative: 5 - values.signup, loginRemainingConservative: 20 - values.login, usesSignup: !this.resuming }, "fixture-isolation");
  }
  async strictTLS() {
    const url = new URL(this.target.origin); const ca = readFileSync(resolve(root, "infra/.state/caddy-root.crt"));
    const status = await new Promise<number>((yes, no) => { const request = get({ hostname: "127.0.0.1", port: 443, servername: url.hostname, path: "/api/health/live", headers: { Host: url.host }, ca, rejectUnauthorized: true, timeout: 10_000 }, (response) => { response.resume(); response.on("end", () => yes(response.statusCode ?? 0)); }); request.on("error", no); request.on("timeout", () => request.destroy(new Error("strict TLS timeout"))); });
    expect(status).toBe(200); this.record("fixture.strict-node-tls", { verified: true, health: status, browserIgnoreHTTPSErrors: true }, "fixture-isolation");
  }
  async observe(page: Page) {
    this.contexts.add(page.context());
    await page.route("**/api/**", (route) => this.track((async () => {
      const request = route.request(); ensure(new URL(request.url()).origin === this.target.origin, "request origin");
      if (["POST", "PATCH", "DELETE"].includes(request.method()) && !new URL(request.url()).pathname.startsWith("/api/auth/")) {
        this.writes.push({ method: z.enum(["POST", "PATCH", "DELETE"]).parse(request.method()), path: new URL(request.url()).pathname, body: JSON.parse(request.postData() ?? "null") }); this.journal();
      }
      await route.continue();
    })()));
  }
  async register(page: Page) {
    this.quota(); await this.strictTLS(); await this.observe(page);
    if (this.resuming) { await this.login(page); this.record("fixture.resumed-login", { signupUsed: false, actualLogin: 200, priorFinancialStatePreservedUntilOwnedCleanup: true }, "fixture-isolation"); return; }
    await page.goto("/sign-up");
    await expect.poll(async () => { await page.getByRole("button", { name: "สร้างบัญชี", exact: true }).click(); return page.getByLabel("ชื่อผู้ใช้", { exact: true }).getAttribute("aria-invalid"); }).toBe("true");
    await page.getByLabel("ชื่อผู้ใช้", { exact: true }).fill(this.username); await page.getByLabel("อีเมล", { exact: true }).fill(this.email);
    await page.getByLabel("รหัสผ่าน", { exact: true }).fill(this.password); await page.getByLabel("ยืนยันรหัสผ่าน", { exact: true }).fill(this.password);
    const response = page.waitForResponse((response) => response.url().endsWith("/api/auth/sign-up") && response.request().method() === "POST");
    await page.getByRole("button", { name: "สร้างบัญชี", exact: true }).click(); expect((await response).status()).toBe(201); await expect(page).toHaveURL(/\/onboarding$/);
    await expect(page.getByRole("button", { name: "สร้างบัญชีแรก", exact: true })).toBeEnabled();
    this.owner = z.uuid().parse(this.sql(`SELECT id FROM users WHERE username=${quote(this.username)} AND email=${quote(this.email)};`)); this.journal();
  }
  async remote(browser: Browser) {
    const context = await browser.newContext({ baseURL: this.target.origin, ignoreHTTPSErrors: true, timezoneId: "Asia/Bangkok" }); this.contexts.add(context);
    const page = await context.newPage(); await this.login(page); await expect(page).toHaveURL(/\/$/); return page;
  }
  private async login(page: Page) {
    await page.goto("/login");
    const identifier = page.getByLabel("อีเมลหรือชื่อผู้ใช้", { exact: true });
    await expect.poll(async () => { await page.getByRole("button", { name: "เข้าสู่ระบบ", exact: true }).click(); return identifier.getAttribute("aria-invalid"); }).toBe("true");
    await identifier.fill(this.username); await page.getByLabel("รหัสผ่าน", { exact: true }).fill(this.password);
    const response = page.waitForResponse((response) => response.url().endsWith("/api/auth/login") && response.request().method() === "POST");
    await page.getByRole("button", { name: "เข้าสู่ระบบ", exact: true }).click(); expect((await response).status()).toBe(200); await expect(page).toHaveURL(/\/(?:onboarding)?$/);
  }
  needsFirstAccount() { ensure(this.owner, "owner missing"); return this.sql(`SELECT count(*) FROM accounts WHERE user_id=${quote(this.owner)};`) === "0"; }
  async send(page: Page, mutation: Mutation): Promise<Wire> {
    ensure(new URL(page.url()).origin === this.target.origin, "mutation origin"); this.writes.push(mutation); this.journal();
    return this.track(page.evaluate(async (command) => { const bootstrap = await fetch("/api/auth/csrf", { cache: "no-store", signal: AbortSignal.timeout(10_000) }); const token = await bootstrap.json(); const response = await fetch(command.path, { method: command.method, signal: AbortSignal.timeout(10_000), headers: { "Content-Type": "application/json", "X-CSRF-Token": token.token, ...(command.key ? { "Idempotency-Key": command.key } : {}) }, body: JSON.stringify(command.body) }); return { status: response.status, payload: response.status === 204 ? null : await response.json() as unknown }; }, mutation));
  }
  async read(page: Page, path: string): Promise<unknown> { return this.track(page.evaluate(async (path) => { const response = await fetch(path, { cache: "no-store", signal: AbortSignal.timeout(10_000) }); if (!response.ok) throw new Error(`read ${response.status}`); return response.json() as unknown; }, path)); }
  async categories(page: Page) { const result = await this.read(page, "/api/categories/management"); ensure(isManagedCategories(result), "category contract"); return result.categories; }
  async category(page: Page, alias: string, type = "income") { const result = await this.send(page, { method: "POST", path: "/api/categories", body: { type, name: `${this.marker} ${alias}`, color: "#0891B2", icon: "gift" } }); ensure(result.status === 201 && isManagedCategorySnapshot(result.payload), "category seed"); return result.payload.category; }
  async account(page: Page, alias: string, onboarding = false) {
    const name = `${this.marker} ${alias}`; this.plannedAccounts.add(name); this.journal();
    const result = await this.send(page, { method: "POST", path: onboarding ? "/api/onboarding/complete" : "/api/accounts", body: { name, type: "cash", openingBalanceMinor: "0", trackingStartDate: "2026-09-24" } });
    expect(result.status).toBe(201); return z.object({ id: z.string() }).parse(result.payload);
  }
  async loss(page: Page, path: string, method: string) {
    const committed = deferred<Wire>(), delivered = deferred<void>(); const target = resolveAPIRequestTarget(this.target.origin); let count = 0;
    const handler = (route: Route) => this.track((async () => {
      if (route.request().method() !== method) return route.fallback(); count++;
      try { const headers = await route.request().allHeaders(); const response = await route.fetch({ url: `${target.baseURL}${path}`, headers: { ...headers, Host: target.host }, timeout: 10_000 }); const payload: unknown = response.status() === 204 ? null : await response.json(); committed.resolve({ status: response.status(), payload });
        if (response.status() === 204) await route.abort("failed"); else await route.fulfill({ status: response.status(), contentType: "application/json", body: "{" }); delivered.resolve(); }
      catch (error) { committed.reject(error); delivered.reject(error); throw error; }
    })());
    await page.route(`**${path}`, handler);
    return { committed: committed.promise, delivered: delivered.promise, count: () => count, close: () => page.unroute(`**${path}`, handler) };
  }
  async screenshot(page: Page, name: string) { const path = resolve(this.output, `${name}.png`); await page.screenshot({ path, fullPage: false, mask: [page.locator("aside p")] }); this.screenshots.push(name); }
  private async closeContexts() {
    await Promise.allSettled([...this.pending]);
    for (const context of [...this.contexts].reverse()) await context.close();
    await Promise.allSettled([...this.pending]);
  }
  private assertOwnedScope() {
    ensure(this.owner && /^par240_[a-f0-9]{16}$/.test(this.username), "cleanup namespace"); const owner = quote(this.owner);
    expect(this.sql(`SELECT count(*) FROM users WHERE id=${owner} AND username=${quote(this.username)} AND email=${quote(this.email)};`)).toBe("1");
    const accounts = z.array(z.string()).parse(JSON.parse(this.sql(`SELECT COALESCE(jsonb_agg(name),'[]') FROM accounts WHERE user_id=${owner};`)));
    ensure(accounts.every((name) => this.plannedAccounts.has(name)), "unplanned accounts refuse cleanup");
    const notes = z.array(z.string().nullable()).parse(JSON.parse(this.sql(`SELECT COALESCE(jsonb_agg(note),'[]') FROM transactions WHERE user_id=${owner};`))); ensure(notes.every((note) => [...this.markers].some((marker) => note?.startsWith(marker))), "unplanned transactions refuse cleanup");
  }
  async retainFailure() {
    await this.closeContexts();
    if (!this.owner) { const id = this.sql(`SELECT id FROM users WHERE username=${quote(this.username)} AND email=${quote(this.email)};`); if (!id) return false; this.owner = z.uuid().parse(id); }
    this.assertOwnedScope(); expect(this.foreignFingerprint()).toBe(this.baseline); this.journal(); this.record("fixture.retained-for-resume", { exactOwnedIdentity: true, privateManifestOnly: true, nonfixtureUnchanged: true, noSignupOnResume: true }, "fixture-isolation"); return true;
  }
  async cleanup() {
    await this.closeContexts();
    if (!this.owner) { const id = this.sql(`SELECT id FROM users WHERE username=${quote(this.username)} AND email=${quote(this.email)};`); if (!id) return; this.owner = z.uuid().parse(id); }
    this.assertOwnedScope(); const owner = quote(this.owner);
    const snapshot = `SELECT jsonb_build_object('owner',(SELECT jsonb_build_object('id',id,'username',username,'email',email) FROM users WHERE id=${owner}),'accounts',(SELECT COALESCE(jsonb_agg(to_jsonb(a) ORDER BY id),'[]') FROM accounts a WHERE user_id=${owner}),'categories',(SELECT COALESCE(jsonb_agg(to_jsonb(c) ORDER BY id),'[]') FROM categories c WHERE user_id=${owner}),'transactions',(SELECT COALESCE(jsonb_agg(to_jsonb(t) ORDER BY id),'[]') FROM transactions t WHERE user_id=${owner}),'claims',(SELECT COALESCE(jsonb_agg(to_jsonb(i) ORDER BY operation,idempotency_key),'[]') FROM idempotency_records i WHERE user_id=${owner}))`;
    const guard = this.sql(snapshot);
    this.sql(`BEGIN; LOCK TABLE users,accounts,categories,transactions,idempotency_records IN SHARE ROW EXCLUSIVE MODE; DO $$ BEGIN IF NOT EXISTS(SELECT 1 FROM users WHERE id=${owner} AND username=${quote(this.username)} AND email=${quote(this.email)}) OR ${quote(guard)}::jsonb <> (${snapshot}) THEN RAISE EXCEPTION 'FT19B cleanup changed'; END IF; END $$; DELETE FROM idempotency_records WHERE user_id=${owner}; DELETE FROM transactions WHERE user_id=${owner}; DELETE FROM accounts WHERE user_id=${owner}; DELETE FROM categories WHERE user_id=${owner}; DELETE FROM sessions WHERE user_id=${owner}; DELETE FROM security_events WHERE user_id=${owner}; DELETE FROM users WHERE id=${owner} AND username=${quote(this.username)} AND email=${quote(this.email)}; COMMIT;`);
    expect(this.sql(`SELECT count(*) FROM users WHERE id=${owner};`)).toBe("0"); expect(this.foreignFingerprint()).toBe(this.baseline); this.record("fixture.cleanup", { ownedRemoved: true, nonfixtureUnchanged: true, rateCountersUntouched: true }, "fixture-isolation");
  }
  report(info: TestInfo, failure: string | null, cleanup: string | null) {
    expect(proofSourceHashes()).toEqual(this.sourceHashes);
    const currentFile = resolve(root, ".audit/ft19b", `private-end-source-${this.runId}.json`); run("node", ["apps/frontend/tools/category-lifecycle-runtime.mjs", "--capture", "--output", currentFile]);
    expect(z.object({ productionInputHash: z.string() }).parse(JSON.parse(readFileSync(currentFile, "utf8"))).productionInputHash).toBe(this.target.productionInputHash);
    writeFileSync(resolve(this.output, "report.json"), JSON.stringify({ namespace: "FT19B", runId: this.runId, project: info.project.name, sourceCommit: this.target.sourceCommit, productionInputHash: this.target.productionInputHash, sourceHashes: this.sourceHashes, images: this.target.services.map(({ service, image }) => ({ service, image })), failure, cleanup, checks: this.checks, screenshots: this.screenshots, limitations: ["Chromium viewport emulation; physical Safari/devices and owner acceptance not run", "Browser ignoreHTTPSErrors=true; strict Node TLS verified separately", "Controlled commit-then-loss forwarding is labelled separately"] }, null, 2));
  }
}
export function bindCategoryFixture(info: TestInfo) {
  const file = process.env.FT19B_TARGET_FILE; ensure(file, "explicit target file required"); const target = targetSchema.parse(JSON.parse(readFileSync(resolve(file), "utf8"))); ensure(info.project.use.baseURL === target.origin, "browser baseURL mismatch"); expect(info.retry).toBe(0); expect(info.config.workers).toBe(1);
  let refused = 0;
  for (const wrong of [{ ...target, sourceCommit: "0".repeat(40) }, { ...target, productionInputHash: "0".repeat(64) }, { ...target, configFile: resolve(root, "wrong.yaml") }, { ...target, services: target.services.map((service, index) => index === 0 ? { ...service, image: `sha256:${"0".repeat(64)}` } : service) }]) {
    try { new CategoryFixture(wrong); } catch { refused++; }
  }
  expect(refused).toBe(4); const fixture = new CategoryFixture(target);
  fixture.record("fixture.binding-controls", { wrongCommit: true, wrongSourceHash: true, wrongConfig: true, wrongImage: true, preAuthRejections: refused }, "fixture-isolation"); return fixture;
}
export async function categoryUI(page: Page, category: ManagedCategoryResponse, action: "archive" | "unarchive" | "delete", status = 200) {
  await page.goto("/settings/categories"); await page.getByRole("tab", { name: category.type === "income" ? "รายรับ" : "รายจ่าย", exact: true }).click();
  await page.getByRole("tab", { name: category.archived ? "เก็บไว้" : "ใช้งาน", exact: true }).click();
  await page.getByRole("button", { name: `${action === "archive" ? "เก็บหมวด" : action === "unarchive" ? "นำกลับมาใช้งาน" : "ลบถาวร"} ${category.name}`, exact: true }).click();
  const response = page.waitForResponse((response) => new URL(response.url()).pathname === `/api/categories/${category.id}${action === "delete" ? "" : `/${action}`}` && response.request().method() === (action === "delete" ? "DELETE" : "POST"));
  await page.getByRole("button", { name: `ยืนยัน${action === "archive" ? "เก็บหมวด" : action === "unarchive" ? "นำหมวดกลับมาใช้งาน" : "ลบหมวดถาวร"}`, exact: true }).click(); expect((await response).status()).toBe(status);
  if (status < 300) await expect(page.getByRole("alertdialog")).toHaveCount(0);
}
