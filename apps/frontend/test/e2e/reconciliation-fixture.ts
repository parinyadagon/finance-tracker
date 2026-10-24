import { randomUUID, createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { expect, type Page, type Route, type TestInfo } from "@playwright/test";
import { z } from "zod";
import { isAccountList, isAccountSummary } from "@/lib/api/account";
import { isTransactionDetail } from "@/lib/api/transaction";
import { isReconciliationResult } from "@/features/transactions/reconciliation/api";
import { signInTransferFixture } from "./transfer-fixture";
import { isIncomeCategoryList, isExpenseCategoryList } from "@/features/transactions/api/contract";
import { chooseOption } from "./controls";
import { resolveAPIRequestTarget } from "./request-target";

const root = resolve(process.cwd(), "../..");
const privateIdentityPath = resolve(root, ".audit/par234-owner/identity.json");
const identitySchema = z.object({ identifier: z.string().regex(/^par234_[a-z0-9]{14}$/), password: z.string().min(1), register: z.boolean(), registered: z.boolean() });
type FixtureIdentity = z.infer<typeof identitySchema>;
type WireAttempt = { key?: string; body: string | null; result: unknown };
type Receipt = { step: string; passed: boolean; sameKey?: boolean; sameBody?: boolean; sameResult?: boolean; mutations?: number; expectedMinor?: string; actualMinor?: string };
type ViewportReceipt = { width: number; theme: string; noOverflow: boolean; nonblank: boolean; noOverlay: boolean; focusVisible: boolean; dockClear: boolean; screenshot: string };

function sql(statement: string) {
  return execFileSync("docker", ["compose", "--project-name", "finance-tracker-backend", "--file", resolve(root, "infra/compose.yaml"), "--env-file", resolve(root, "infra/.env.local"), "exec", "-T", "postgres-preview", "psql", "-U", "postgres", "-d", "finance_preview", "-v", "ON_ERROR_STOP=1", "-At"], { cwd: root, input: statement, encoding: "utf8", stdio: ["pipe", "pipe", "pipe"] }).trim();
}
export async function signInReconciliationFixture(page: Page) {
  let stored: string | undefined;
  try { stored = await readFile(privateIdentityPath, "utf8"); }
  catch (error) { if (!(error instanceof Error && "code" in error && error.code === "ENOENT")) throw error; }
  const identity: FixtureIdentity = stored ? identitySchema.parse(JSON.parse(stored)) : { identifier: `par234_${randomUUID().replaceAll("-", "").slice(0, 14)}`, password: randomUUID(), register: true, registered: false };
  if (!/^par234_[a-z0-9]{14}$/.test(identity.identifier)) throw new Error("FT17 fixture identity guard failed");
  await mkdir(resolve(root, ".audit/par234-owner"), { recursive: true });
  await writeFile(privateIdentityPath, JSON.stringify(identity), { mode: 0o600 });
  if (sql(`SELECT count(*) FROM users WHERE username='${identity.identifier}' AND email='${identity.identifier}@example.com';`) === "1") identity.registered = true;
  await signInTransferFixture(page, { ...identity, register: !identity.registered });
  identity.registered = true; identity.register = false;
  await writeFile(privateIdentityPath, JSON.stringify(identity), { mode: 0o600 });
  return identity;
}
export async function cleanupReconciliationFixture(identity: FixtureIdentity) {
  if (!/^par234_[a-z0-9]{14}$/.test(identity.identifier)) throw new Error("FT17 cleanup identity guard failed");
  const name = identity.identifier, owner = sql(`SELECT id::text FROM users WHERE username='${name}' AND email='${name}@example.com';`);
  if (!/^[0-9a-f-]{36}$/.test(owner)) throw new Error("FT17 cleanup owner guard failed");
  const guard = `id='${owner}' AND username='${name}' AND email='${name}@example.com'`;
  sql(`BEGIN;
DO $$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM users WHERE ${guard}) THEN RAISE EXCEPTION 'fixture owner guard'; END IF;
 IF EXISTS(SELECT 1 FROM accounts WHERE user_id='${owner}' AND name NOT LIKE 'FT17B %' AND name <> 'FT16 fixture base') THEN RAISE EXCEPTION 'fixture account marker'; END IF;
 IF EXISTS(SELECT 1 FROM transactions WHERE user_id='${owner}' AND COALESCE(note,'') NOT LIKE 'FT17B %') THEN RAISE EXCEPTION 'fixture transaction marker'; END IF;
END $$;
DELETE FROM idempotency_records WHERE user_id='${owner}';
DELETE FROM transactions WHERE user_id='${owner}';
DELETE FROM accounts WHERE user_id='${owner}';
DELETE FROM categories WHERE user_id='${owner}';
DELETE FROM sessions WHERE user_id='${owner}';
DELETE FROM security_events WHERE user_id='${owner}';
DELETE FROM users WHERE ${guard}; COMMIT;`);
  expect(sql(`SELECT count(*) FROM users WHERE id='${owner}';`)).toBe("0");
  expect(sql(`SELECT count(*) FROM idempotency_records WHERE user_id='${owner}';`)).toBe("0");
  const retained = identitySchema.parse(JSON.parse(await readFile(privateIdentityPath, "utf8")));
  if (retained.identifier === identity.identifier) await writeFile(privateIdentityPath, JSON.stringify({ ...identity, registered: false, register: true }), { mode: 0o600 });
}
async function read(page: Page, path: string): Promise<unknown> {
  return page.evaluate(async (path) => { const result = await fetch(path, { cache: "no-store" }); if (!result.ok) throw new Error(`read status ${result.status}`); return result.json(); }, path);
}
async function mutate(page: Page, path: string, method: string, body: unknown, key?: string) {
  return page.evaluate(async ({ path, method, body, key }) => {
    const bootstrap = await fetch("/api/auth/csrf", { cache: "no-store" }), csrf = await bootstrap.json();
    const result = await fetch(path, { method, headers: { "Content-Type": "application/json", "X-CSRF-Token": csrf.token, ...(key ? { "Idempotency-Key": key } : {}) }, body: JSON.stringify(body) });
    return { status: result.status, payload: await result.json() as unknown };
  }, { path, method, body, key });
}
async function accountBalance(page: Page, id: string) {
  const value = await read(page, "/api/accounts"); if (!isAccountList(value)) throw new Error("invalid account list");
  const account = value.find((item) => item.id === id); if (!account) throw new Error("fixture account missing"); return account.balanceMinor;
}
function gate() { let release!: () => void; const promise = new Promise<void>((yes) => { release = yes; }); return { release, promise }; }
async function holdCommitted(page: Page, path: string, method: "POST" | "PATCH", expectedStatus: number) {
  const release = gate(), committed = gate(), completed = gate(); const attempts: WireAttempt[] = [];
  const target = resolveAPIRequestTarget(new URL(page.url()).origin), pattern = `**${path}`;
  const handler = async (route: Route) => {
    if (route.request().method() !== method) { await route.continue(); return; }
    const headers = await route.request().allHeaders();
    const response = await route.fetch({ url: `${target.baseURL}${path}`, headers: { ...headers, Host: target.host } });
    expect(response.status()).toBe(expectedStatus);
    attempts.push({ key: headers["idempotency-key"], body: route.request().postData(), result: await response.json() as unknown });
    if (attempts.length === 1) { committed.release(); await release.promise; try { await route.abort("failed"); } catch { if (new URL(page.url()).pathname !== "/login") throw new Error("held request completion failed"); } completed.release(); }
    else await route.fulfill({ response });
  };
  await page.route(pattern, handler);
  return { attempts, committed: committed.promise, finish: async () => { release.release(); await completed.promise; }, close: () => page.unroute(pattern, handler) };
}
async function delayClientScripts(page: Page, url: string) {
  const release = gate(); let requests = 0;
  const pattern = "**/_next/static/**/*.js";
  const handler = async (route: Route) => { requests++; await release.promise; await route.continue(); };
  await page.route(pattern, handler); await page.goto(url, { waitUntil: "commit" });
  return { count: () => requests, release: async () => { release.release(); await page.waitForLoadState("networkidle"); await page.unroute(pattern, handler); } };
}
async function fill(page: Page, actual: string, reason: string) {
  await page.getByLabel("ยอดเงินจริง (บาท)", { exact: true }).fill(actual); await page.getByLabel("เหตุผล", { exact: true }).fill(reason);
}
async function openFromAccounts(page: Page, accountName: string) {
  await page.getByRole("link", { name: "กลับหน้าบัญชี", exact: true }).click();
  const card = page.locator('[data-slot="card"]').filter({ has: page.getByRole("heading", { name: accountName, exact: true }) });
  await card.getByRole("link", { name: "กระทบยอดบัญชี", exact: true }).click();
}

export async function runReconciliationProof(page: Page, identity: FixtureIdentity, info: TestInfo) {
  const marker = `FT17B ${randomUUID().slice(0, 8)}`, receipts: Receipt[] = [], viewports: ViewportReceipt[] = [], stateScreenshots: string[] = [];
  let pageErrors = 0, unexpectedConsoleErrors = 0, mutationCount = 0, cleanup = false;
  page.on("pageerror", () => { pageErrors++; });
  page.on("console", (message) => { if (message.type() === "error" && !/net::ERR_FAILED|Failed to load resource.*(?:409|503)/.test(message.text())) unexpectedConsoleErrors++; });
  page.on("request", (request) => { if (request.method() === "POST" && /\/reconciliations$/.test(new URL(request.url()).pathname)) mutationCount++; });
  const add = async (step: string, expectedMinor: bigint, accountId: string) => {
    const actualMinor = await accountBalance(page, accountId); expect(actualMinor).toBe(expectedMinor.toString()); receipts.push({ step, passed: true, expectedMinor: expectedMinor.toString(), actualMinor });
  };
  const captureState = async (label: string) => { const filename = `ft17b-${label}.png`; await page.locator("main").screenshot({ path: info.outputPath(filename) }); stateScreenshots.push(filename); };
  try {
    const trackingStartDate = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
    const createdAccount = await mutate(page, "/api/accounts", "POST", { name: `${marker} cash`, type: "cash", openingBalanceMinor: "10000", trackingStartDate });
    expect(createdAccount.status).toBe(201); if (!isAccountSummary(createdAccount.payload)) throw new Error("invalid fixture account");
    const account = createdAccount.payload, path = `/api/accounts/${account.id}/reconciliations`;
    const formHydration = await delayClientScripts(page, `/reconciliation?accountId=${account.id}`);
    try {
      await expect(page.getByLabel("ยอดเงินจริง (บาท)", { exact: true })).toBeDisabled();
      await expect(page.getByLabel("เหตุผล", { exact: true })).toBeDisabled();
      await expect(page.getByRole("button", { name: "บันทึกการกระทบยอด", exact: true })).toBeDisabled();
      await expect(page.getByText("กำลังเตรียมฟอร์ม…", { exact: true })).toBeVisible();
      await expect.poll(formHydration.count).toBeGreaterThan(0); await captureState("reconciliation-preparing");
    } finally { await formHydration.release(); }
    await expect(page.getByLabel("ยอดเงินจริง (บาท)", { exact: true })).toBeEnabled();
    receipts.push({ step: "controlled slow real Next chunks keep reconciliation SSR controls disabled until form owner ready", passed: true });
    await expect(page.getByRole("heading", { name: "กระทบยอดบัญชี", exact: true })).toBeVisible();
    expect(new URL(page.url()).pathname).toBe("/reconciliation"); await expect(page).toHaveTitle(/Finance Tracker/);
    await expect(page.getByLabel("บัญชี", { exact: true })).toContainText(account.name);
    await page.getByRole("button", { name: "บันทึกการกระทบยอด", exact: true }).click();
    await expect(page.getByLabel("ยอดเงินจริง (บาท)", { exact: true })).toBeFocused();
    receipts.push({ step: "deep link, required validation and keyboard focus", passed: true });
    for (const width of [320, 390, 768, 1440]) for (const theme of ["light", "dark"]) {
      await page.setViewportSize({ width, height: 900 });
      await page.evaluate((theme) => { document.documentElement.dataset.theme = theme; document.documentElement.classList.toggle("dark", theme === "dark"); }, theme);
      await page.getByRole("button", { name: "บันทึกการกระทบยอด", exact: true }).scrollIntoViewIfNeeded();
      await page.getByRole("button", { name: "บันทึกการกระทบยอด", exact: true }).focus();
      await page.keyboard.press("Shift+Tab"); await page.keyboard.press("Tab");
      const metrics = await page.evaluate(() => {
        const main = document.querySelector("main"), focused = document.activeElement, button = document.querySelector('button[type="submit"]');
        const navigation = document.querySelector('nav[aria-label="เมนูหลัก"]'), bounds = button?.getBoundingClientRect(), dock = navigation?.getBoundingClientRect();
        return { noOverflow: document.documentElement.scrollWidth <= innerWidth, nonblank: Boolean(main && main.textContent && main.getBoundingClientRect().height > 100), noOverlay: !document.querySelector('[data-slot="dialog-overlay"]'), focusVisible: Boolean(focused?.matches(":focus-visible")), dockClear: !dock || !bounds || innerWidth >= 768 || bounds.bottom <= dock.top || bounds.top >= dock.bottom };
      });
      expect(metrics).toEqual({ noOverflow: true, nonblank: true, noOverlay: true, focusVisible: true, dockClear: true });
      const filename = `ft17b-${width}-${theme}.png`, screenshot = info.outputPath(filename);
      await page.locator("main").screenshot({ path: screenshot }); viewports.push({ width, theme, ...metrics, screenshot: filename });
    }
    await page.setViewportSize({ width: 390, height: 900 });
    await fill(page, "110.00", `${marker} positive`);
    const positiveResponse = page.waitForResponse((response) => response.url().endsWith(path) && response.request().method() === "POST");
    await page.getByRole("button", { name: "บันทึกการกระทบยอด", exact: true }).click();
    const positive = await positiveResponse, positiveResult: unknown = await positive.json(); expect(positive.status()).toBe(201);
    if (!isReconciliationResult(positiveResult) || positiveResult.status !== "created") throw new Error("positive result missing");
    expect(positiveResult.differenceMinor).toBe("1000"); await expect(page.getByText("กระทบยอดสำเร็จ", { exact: true })).toBeVisible(); await add("positive created", BigInt(11000), account.id);
    await page.getByRole("button", { name: "เริ่มกระทบยอดใหม่", exact: true }).click(); await fill(page, "-5.00", `${marker} negative`);
    await expect(page.getByText("คำเตือน ยอดเงินจริงติดลบ", { exact: true })).toBeVisible();
    const held = await holdCommitted(page, path, "POST", 201);
    await page.getByRole("button", { name: "บันทึกการกระทบยอด", exact: true }).click(); await held.committed;
    await page.keyboard.press("Enter"); await expect(page.getByRole("button", { name: "กำลังบันทึก…", exact: true })).toBeDisabled(); await captureState("pending-retained-intent");
    await openFromAccounts(page, account.name); await expect(page.getByLabel("ยอดเงินจริง (บาท)", { exact: true })).toHaveValue("-5.00");
    expect(held.attempts).toHaveLength(1); await held.finish();
    await page.getByRole("button", { name: "ตรวจผล / ลองอีกครั้งด้วยคำขอเดิม", exact: true }).click(); await expect(page.getByText("กระทบยอดสำเร็จ", { exact: true })).toBeVisible();
    expect(held.attempts).toHaveLength(2); expect(held.attempts[0]).toEqual(held.attempts[1]); await held.close();
    receipts.push({ step: "real committed negative response lost, double-submit fenced, navigation retains intent and same-key/body/result retry", passed: true, sameKey: true, sameBody: true, sameResult: true, mutations: 2 });
    const negativeResult = held.attempts[0].result; if (!isReconciliationResult(negativeResult) || negativeResult.status !== "created") throw new Error("negative result missing");
    await add("negative created", BigInt(-500), account.id);
    await openFromAccounts(page, account.name); await expect(page.getByText("กระทบยอดสำเร็จ", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "เริ่มกระทบยอดใหม่", exact: true }).click(); await fill(page, "-5.00", `${marker} noop`);
    const noopHeld = await holdCommitted(page, path, "POST", 200); await page.getByRole("button", { name: "บันทึกการกระทบยอด", exact: true }).click(); await noopHeld.committed; await noopHeld.finish();
    const categories = await read(page, "/api/categories/income");
    if (!isIncomeCategoryList(categories) || !categories[0]) throw new Error("fixture category missing");
    const body = z.object({ occurredAt: z.string() }).parse(JSON.parse(noopHeld.attempts[0].body ?? "null"));
    expect((await mutate(page, "/api/transactions/income", "POST", { destinationAccountId: account.id, categoryId: categories[0].id, amountMinor: "123", occurredAt: body.occurredAt, note: `${marker} income` }, randomUUID())).status).toBe(201);
    await page.getByRole("button", { name: "ตรวจผล / ลองอีกครั้งด้วยคำขอเดิม", exact: true }).click(); await expect(page.getByText("ไม่ได้สร้าง Adjustment หรือรหัสธุรกรรม", { exact: true })).toBeVisible();
    expect(noopHeld.attempts).toHaveLength(2); expect(noopHeld.attempts[0]).toEqual(noopHeld.attempts[1]); await noopHeld.close(); await add("no-op replay after later income", BigInt(-377), account.id);
    await expect(page.getByRole("region", { name: "ยอดปัจจุบัน" })).toContainText("−฿3.77"); await captureState("noop-asof-versus-current");
    receipts.push({ step: "immutable no-op retained after ledger change", passed: true, sameKey: true, sameBody: true, sameResult: true });
    await page.getByRole("button", { name: "เริ่มกระทบยอดใหม่", exact: true }).click(); await fill(page, "0", `${marker} read-failure`);
    let failReads = true;
    const failAccountRead = async (route: Route) => { if (route.request().method() === "GET" && failReads) await route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ code: "UNAVAILABLE", message: "unavailable", fieldErrors: {}, requestId: "ft17-safe-read-fault" }) }); else await route.continue(); };
    await page.route("**/api/accounts", failAccountRead);
    await page.getByRole("button", { name: "บันทึกการกระทบยอด", exact: true }).click(); await expect(page.getByText("บันทึกสำเร็จแล้ว แต่โหลดข้อมูลล่าสุดไม่ได้", { exact: true })).toBeVisible();
    await captureState("saved-read-failure");
    const beforeRepair = mutationCount; failReads = false; await page.unroute("**/api/accounts", failAccountRead);
    await page.getByRole("button", { name: "โหลดข้อมูลอีกครั้ง", exact: true }).first().click(); await expect(page.getByRole("region", { name: "ยอดปัจจุบัน" })).toContainText("฿0.00"); expect(mutationCount).toBe(beforeRepair);
    receipts.push({ step: "real save plus controlled read failure repairs reads with zero extra POST", passed: true, mutations: 0 });
    const id = negativeResult.adjustment.id, detailPath = `/api/transactions/${id}`;
    const reasonHydration = await delayClientScripts(page, `/transactions/${id}/edit`);
    try {
      await expect(page.getByLabel("เหตุผล", { exact: true })).toBeDisabled();
      await expect(page.getByLabel("เหตุผล", { exact: true })).toHaveValue(`${marker} negative`);
      await expect(page.getByRole("button", { name: "บันทึกเหตุผล", exact: true })).toBeDisabled();
      await expect(page.getByText("กำลังเตรียมฟอร์ม…", { exact: true })).toBeVisible();
      await expect.poll(reasonHydration.count).toBeGreaterThan(0); await captureState("reason-preparing");
    } finally { await reasonHydration.release(); }
    await expect(page.getByLabel("เหตุผล", { exact: true })).toBeEnabled();
    await expect(page.getByRole("heading", { name: "แก้เหตุผล Adjustment", exact: true })).toBeVisible();
    expect(await page.getByRole("combobox").count()).toBe(0); expect(await page.getByLabel("จำนวนเงิน (บาท)", { exact: true }).count()).toBe(0);
    await page.getByLabel("เหตุผล", { exact: true }).fill(`${marker} observed`);
    await expect(page.getByLabel("เหตุผล", { exact: true })).toHaveValue(`${marker} observed`);
    const patch = await holdCommitted(page, `${detailPath}/adjustment-reason`, "PATCH", 200);
    await page.getByRole("button", { name: "บันทึกเหตุผล", exact: true }).click(); await patch.committed; expect(z.object({ reason: z.string(), version: z.number() }).parse(JSON.parse(patch.attempts[0].body ?? "null")).reason).toBe(`${marker} observed`); await patch.finish(); await patch.close();
    receipts.push({ step: "controlled slow real Next chunks protect SSR saved reason then one fill matches actual committed PATCH exactly", passed: true, sameBody: true });
    await page.getByRole("button", { name: "ตรวจผล / โหลดข้อมูลล่าสุด", exact: true }).click(); await page.getByRole("button", { name: "ยอมรับข้อมูลล่าสุดมีเหตุผลนี้แล้ว", exact: true }).click();
    await expect(page).toHaveURL(/\/transactions(?:\?|$)/); receipts.push({ step: "real reason PATCH committed response lost and latest desired-state acknowledgement without another PATCH", passed: true, mutations: 1 });
    await page.goto(`/transactions/${id}/edit`); await page.getByLabel("เหตุผล", { exact: true }).fill(`${marker} keep draft`);
    const latest = await read(page, detailPath); if (!isTransactionDetail(latest)) throw new Error("fixture detail invalid");
    expect((await mutate(page, `${detailPath}/adjustment-reason`, "PATCH", { reason: `${marker} external`, version: latest.version })).status).toBe(200);
    await page.getByRole("button", { name: "บันทึกเหตุผล", exact: true }).click(); await expect(page.getByText("ข้อมูลล่าสุดเปลี่ยนแล้ว", { exact: true })).toBeVisible();
    await expect(page.getByLabel("เหตุผล", { exact: true })).toHaveValue(`${marker} keep draft`);
    for (const width of [320, 390, 768, 1440]) for (const theme of ["light", "dark"]) {
      await page.setViewportSize({ width, height: 900 }); await page.evaluate((theme) => { document.documentElement.dataset.theme = theme; }, theme);
      const action = page.getByRole("button", { name: "บันทึกเหตุผล", exact: true });
      await page.getByLabel("เหตุผล", { exact: true }).focus(); await page.keyboard.press("Tab");
      await action.scrollIntoViewIfNeeded();
      const metrics = await page.evaluate(() => {
        const main = document.querySelector("main"), focused = document.activeElement;
        const button = document.querySelector('button[type="submit"]'), bounds = button?.getBoundingClientRect(), dock = document.querySelector('nav[aria-label="เมนูหลัก"]')?.getBoundingClientRect();
        return { noOverflow: document.documentElement.scrollWidth <= innerWidth, nonblank: Boolean(main && main.textContent && main.getBoundingClientRect().height > 100), noOverlay: !document.querySelector('[data-slot="dialog-overlay"]'), focusVisible: Boolean(focused?.matches(":focus-visible")), dockClear: !dock || !bounds || innerWidth >= 768 || bounds.bottom <= dock.top || bounds.top >= dock.bottom };
      });
      expect(metrics).toEqual({ noOverflow: true, nonblank: true, noOverlay: true, focusVisible: true, dockClear: true });
      const filename = `ft17b-reason-conflict-${width}-${theme}.png`; await page.locator("main").screenshot({ path: info.outputPath(filename) });
      viewports.push({ width, theme, ...metrics, screenshot: filename });
    }
    await page.setViewportSize({ width: 390, height: 900 });
    await page.getByRole("button", { name: "ใช้ version ล่าสุดและเก็บเหตุผลที่กรอก", exact: true }).click(); await page.getByRole("button", { name: "บันทึกเหตุผล", exact: true }).click(); await expect(page).toHaveURL(/\/transactions(?:\?|$)/);
    await add("reason-only conflict/edit leaves money unchanged", BigInt(0), account.id); receipts.push({ step: "real reason version conflict and explicit draft preservation", passed: true });
    await page.goto(`/transactions/${id}/edit`); await page.getByRole("button", { name: "ลบ Adjustment ที่บันทึก", exact: true }).click(); await page.getByRole("button", { name: "ยืนยันลบ", exact: true }).click();
    const undo = page.locator(`button[aria-describedby="undo-summary-${id}"]`); await expect(undo).toBeEnabled(); await add("negative Delete", BigInt(11500), account.id);
    const replacement = await mutate(page, path, "POST", { actualBalanceMinor: "0", occurredAt: new Date().toISOString(), reason: `${marker} reconcile after Delete` }, randomUUID());
    expect(replacement.status).toBe(201); await add("new reconciliation after negative Delete", BigInt(0), account.id);
    await undo.click(); await expect(undo).toHaveCount(0); await add("old negative Undo after new reconciliation has ordinary ledger effect", BigInt(-11500), account.id);
    await page.goto(`/transactions/${positiveResult.adjustment.id}/edit`); await page.getByRole("button", { name: "ลบ Adjustment ที่บันทึก", exact: true }).click(); await page.getByRole("button", { name: "ยืนยันลบ", exact: true }).click();
    const positiveUndo = page.locator(`button[aria-describedby="undo-summary-${positiveResult.adjustment.id}"]`); await expect(positiveUndo).toBeEnabled(); await add("positive Delete", BigInt(-12500), account.id);
    await positiveUndo.click(); await expect(positiveUndo).toHaveCount(0); await add("positive Undo", BigInt(-11500), account.id);
    await page.reload(); await add("durable balances after both signs Delete/Undo", BigInt(-11500), account.id);
    const finalDetail = await read(page, detailPath); if (!isTransactionDetail(finalDetail)) throw new Error("final detail missing"); expect(finalDetail.note).toBe(`${marker} keep draft`);
    receipts.push({ step: "Delete/Undo uses saved identity and version, retains reason", passed: true });
    await page.goto(`/reconciliation?accountId=invalid&accountId=${account.id}`); await expect(page.getByText("บัญชีจากลิงก์ใช้ไม่ได้", { exact: true })).toBeVisible(); await expect(page.getByLabel("บัญชี", { exact: true })).toContainText("เลือกบัญชี");
    receipts.push({ step: "invalid duplicate query never falls back", passed: true });
    const secondResult = await mutate(page, "/api/accounts", "POST", { name: `${marker} bank`, type: "bank", openingBalanceMinor: "2000", trackingStartDate });
    if (!isAccountSummary(secondResult.payload)) throw new Error("second account missing");
    for (const kind of ["income", "expense", "transfer"] as const) {
      await page.goto(`/transactions/new${kind === "income" ? "" : `?type=${kind}`}`);
      const role = kind === "income" ? "บัญชีปลายทาง" : "บัญชีต้นทาง";
      await chooseOption(page, page.getByLabel(role, { exact: true }), account.id);
      if (kind === "transfer") await chooseOption(page, page.getByLabel("บัญชีปลายทาง", { exact: true }), secondResult.payload.id);
      else { const values = await read(page, `/api/categories/${kind}`); if ((!isIncomeCategoryList(values) && !isExpenseCategoryList(values)) || !values[0]) throw new Error("legacy category missing"); await chooseOption(page, page.getByLabel(kind === "income" ? "หมวดรายรับ" : "หมวดรายจ่าย", { exact: true }), values[0].id); }
      await page.getByLabel("จำนวนเงิน (บาท)", { exact: true }).fill(kind === "income" ? "1.00" : kind === "expense" ? "0.50" : "0.25");
      await page.getByLabel("หมายเหตุ (ไม่บังคับ)", { exact: true }).fill(`${marker} legacy ${kind}`);
      const response = page.waitForResponse((response) => response.url().endsWith(`/api/transactions/${kind}`) && response.request().method() === "POST");
      await page.getByRole("button", { name: kind === "income" ? "บันทึกรายรับ" : kind === "expense" ? "บันทึกรายจ่าย" : "บันทึกการโอนเงิน", exact: true }).click(); expect((await response).status()).toBe(201);
    }
    await add("legacy Income Expense Transfer UI create regression", BigInt(-11475), account.id);
    expect(await accountBalance(page, secondResult.payload.id)).toBe("2025");
    receipts.push({ step: "real UI Income/Expense/Transfer create preserves all three intent contracts", passed: true });
    const foreignName = `par234_${randomUUID().replaceAll("-", "").slice(0, 14)}`;
    if (!/^par234_[a-z0-9]{14}$/.test(identity.identifier)) throw new Error("foreign source guard");
    const sourceOwner = sql(`SELECT id::text FROM users WHERE username='${identity.identifier}' AND email='${identity.identifier}@example.com';`);
    if (!/^[0-9a-f-]{36}$/.test(sourceOwner)) throw new Error("foreign source owner missing");
    const foreignOwner = sql(`INSERT INTO users(username,email,email_normalized,password_hash) SELECT '${foreignName}','${foreignName}@example.com','${foreignName}@example.com',password_hash FROM users WHERE id='${sourceOwner}' AND username='${identity.identifier}' AND email='${identity.identifier}@example.com' RETURNING id::text;`);
    if (!/^[0-9a-f-]{36}/.test(foreignOwner)) throw new Error("foreign fixture clone failed");
    const foreignIdentity: FixtureIdentity = { identifier: foreignName, password: identity.password, register: false, registered: true };
    const browser = page.context().browser(); if (!browser) throw new Error("browser missing");
    const foreignContext = await browser.newContext({ baseURL: "https://preview.finance-tracker.localhost", ignoreHTTPSErrors: true, timezoneId: "Asia/Bangkok" });
    try {
      const foreign = await foreignContext.newPage(); await signInTransferFixture(foreign, foreignIdentity);
      expect(await foreign.evaluate(async (path) => (await fetch(path)).status, detailPath)).toBe(404);
      await foreign.goto(`/transactions/${id}/edit`); await expect(foreign.getByRole("button", { name: "ตรวจผล / โหลดข้อมูลล่าสุด", exact: true })).toBeVisible();
      expect(await foreign.getByLabel("เหตุผล", { exact: true }).count()).toBe(0);
      expect((await mutate(foreign, `${detailPath}/adjustment-reason`, "PATCH", { reason: "FT17B foreign denied", version: finalDetail.version })).status).toBe(404);
      expect((await mutate(foreign, path, "POST", { actualBalanceMinor: "0", occurredAt: new Date().toISOString(), reason: "FT17B foreign denied" }, randomUUID())).status).toBe(422);
      await add("foreign ownership denied and owner balance unchanged", BigInt(-11475), account.id);
      receipts.push({ step: "guarded isolated foreign identity GET/PATCH/reconciliation denied", passed: true });
      await page.goto(`/reconciliation?accountId=${account.id}`); await fill(page, "1.00", `${marker} late-session`);
      const late = await holdCommitted(page, path, "POST", 201);
      await page.getByRole("button", { name: "บันทึกการกระทบยอด", exact: true }).click(); await late.committed;
      await page.getByRole("button", { name: "ออกจากระบบ", exact: true }).click(); await expect(page).toHaveURL(/\/login$/);
      await late.finish(); await late.close(); await signInTransferFixture(page, foreignIdentity);
      await page.goto("/reconciliation"); await expect(page.getByLabel("ยอดเงินจริง (บาท)", { exact: true })).toHaveValue("");
      await expect(page.getByLabel("เหตุผล", { exact: true })).toHaveValue(""); expect(await page.getByText("กระทบยอดสำเร็จ", { exact: true }).count()).toBe(0);
      receipts.push({ step: "real logout during committed pending response clears old owner intent and rejects late completion in another session", passed: true });
    } finally { await foreignContext.close(); await cleanupReconciliationFixture(foreignIdentity); }
    await signInTransferFixture(page, identity); await add("late committed request remains durable only in original owner ledger", BigInt(100), account.id);
    const noFinancialStorage = await page.evaluate(({ marker, accountId }) => [localStorage, sessionStorage].every((storage) => Object.values(storage).every((value) => !value.includes(marker) && !value.includes(accountId))), { marker, accountId: account.id });
    expect(noFinancialStorage).toBe(true); receipts.push({ step: "no fixture financial state in persistent browser storage", passed: true });
    expect(pageErrors).toBe(0); expect(unexpectedConsoleErrors).toBe(0);
  } finally {
    if (process.env.FT17_KEEP_FIXTURE !== "1") { await cleanupReconciliationFixture(identity); cleanup = true; }
    const sourceCommit = execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim();
    const sourceTreeClean = !execFileSync("git", ["status", "--porcelain"], { cwd: root, encoding: "utf8" }).trim();
    const contractsManifestSha256 = createHash("sha256").update(await readFile(resolve(root, "apps/frontend/lib/api/generated/contracts-manifest.json"))).digest("hex");
    const path = info.outputPath("ft17b-receipts.json");
    await writeFile(path, JSON.stringify({ sourceCommit, sourceTreeClean, contractsManifestSha256, origin: "https://preview.finance-tracker.localhost", receipts, viewports, stateScreenshots, pageErrors, unexpectedConsoleErrors, syntheticOwnerCleanup: cleanup ? "passed including no-op SQL NULL idempotency resources" : "pending retained isolated fixture for login-only rerun", ownerAcceptance: "pending" }, null, 2));
    await info.attach("ft17b-safe-receipts", { path, contentType: "application/json" });
  }
}
