import { randomUUID } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { expect, test, type Browser, type Page, type TestInfo } from "@playwright/test";
import { z } from "zod";
import type { ManagedAccountResponse, UpdateTransactionRequest } from "@/lib/api/generated/ledger";
import { isManagedAccounts } from "@/lib/api/account";
import { isTransactionDetail } from "@/lib/api/transaction";
import { isReconciliationResult } from "@/features/transactions/reconciliation/api";
import { bindLifecycleFixture, lifecycleSourceHashes, type LifecycleFixture, type Mutation, type Wire } from "./account-lifecycle-fixture";
import { awaitProof, type CleanupOutcome } from "./account-lifecycle-await";
import { assertLiteralAccounts, financialTuple } from "./account-lifecycle-oracle";
import { instant } from "./reconciliation-full-stack-oracle";
import { chooseOption } from "./controls";

type Owner = { fixture: LifecycleFixture; page: Page };
type Category = { id: string; name: string };
type Categories = { income: Category; expense: Category };
type PrimaryFailure = { error: unknown };
type CleanupResult = { runId: string; outcome: CleanupOutcome };
type FailureObservation = { message: string; expected: unknown; actual: unknown };
type Kind = "income" | "expense" | "transfer";
type Scope = { owner: Owner; secondOwner: () => Promise<Owner>; peer: () => Promise<Page>; step: (name: string, body: () => Promise<void>) => Promise<void> };
const sqlLiteral = (value: string) => `'${value.replaceAll("'", "''")}'`;
const notFoundSchema = z.object({ code: z.literal("NOT_FOUND"), message: z.string(), fieldErrors: z.record(z.string(), z.array(z.string())), requestId: z.string().min(1) }).strict();
function ensure(value: unknown, message: string): asserts value { if (!value) throw new Error(`FT18C ${message}`); }
function failureObservation(error: unknown): FailureObservation {
  const message = error instanceof Error ? error.message : String(error);
  const matcher = error && typeof error === "object" && "matcherResult" in error ? z.object({ expected: z.unknown().optional(), actual: z.unknown().optional() }).safeParse(error.matcherResult) : undefined;
  return { message, expected: matcher?.success && matcher.data.expected !== undefined ? matcher.data.expected : "named step completes without error", actual: matcher?.success && matcher.data.actual !== undefined ? matcher.data.actual : message };
}

async function withLifecycleFixture(browser: Browser, info: TestInfo, body: (scope: Scope) => Promise<void>) {
  const fixtures: LifecycleFixture[] = [];
  let primary: PrimaryFailure | undefined;
  let failingStep = "fixture registration";
  const testSourceHashes = await lifecycleSourceHashes();
  const openOwner = async () => {
    const fixture = await bindLifecycleFixture(info);
    await fixture.journal(); fixtures.push(fixture);
    const context = await browser.newContext({ baseURL: fixture.target.origin, ignoreHTTPSErrors: true, timezoneId: "Asia/Bangkok", serviceWorkers: "block" });
    fixture.ownContext(context);
    const page = await context.newPage();
    await fixture.observe(page); await fixture.register(page);
    return { fixture, page };
  };
  try {
    const owner = await openOwner();
    await body({ owner, secondOwner: openOwner, peer: async () => {
      const context = await browser.newContext({ baseURL: owner.fixture.target.origin, ignoreHTTPSErrors: true, storageState: await owner.page.context().storageState(), timezoneId: "Asia/Bangkok", serviceWorkers: "block" });
      owner.fixture.ownContext(context);
      const page = await context.newPage(); await owner.fixture.observe(page); await page.goto("/settings/accounts"); return page;
    }, step: async (name, action) => {
      failingStep = name; await test.step(name, action); failingStep = "completed assertions";
    } });
  } catch (error) { primary = { error }; }
  const quiescence: CleanupOutcome[] = [];
  for (const fixture of fixtures) fixture.releaseAll();
  for (const fixture of fixtures) quiescence.push(await fixture.closeOwnedContexts());
  const cleanup: CleanupResult[] = [];
  let dependent: CleanupOutcome = { kind: "passed" };
  for (let index = fixtures.length - 1; index >= 0; index--) {
    const fixture = fixtures[index];
    let outcome = quiescence[index];
    if (dependent.kind !== "passed") outcome = { kind: "withheld", reason: "secondary fixture cleanup did not pass" };
    if (outcome.kind === "passed") {
      try { await fixture.cleanup(); }
      catch (error) { outcome = { kind: "failed", reason: error instanceof Error ? error.message : "unknown guarded cleanup error" }; }
    }
    dependent = outcome; cleanup.push({ runId: fixture.runId, outcome });
  }
  for (const fixture of fixtures) {
    try {
      expect(await lifecycleSourceHashes()).toEqual(testSourceHashes);
      const failure = primary ? failureObservation(primary.error) : undefined;
      await writeFile(resolve(fixture.output, "c-report.json"), JSON.stringify({ namespace: "FT18C", scenario: info.title, failingStep: primary ? failingStep : null, expected: failure ? failure.expected : "all named assertions and conservative settlement pass", actual: failure ? failure.actual : "all named assertions completed", failure: failure?.message, status: primary || cleanup.some(({ outcome }) => outcome.kind !== "passed") ? "failed" : "passed", cleanup, productionInputHash: fixture.target.productionInputHash, testSourceHashes, checks: fixture.checks, limitations: ["Serial two-context last-active commands do not prove PostgreSQL lock overlap.", "Browser runtime results exist only after this source is executed against the bound Preview target."] }, (_key, value: unknown) => typeof value === "bigint" ? value.toString() : value, 2));
    } catch (error) { primary ??= { error }; }
  }
  if (primary) throw primary.error;
  ensure(cleanup.every(({ outcome }) => outcome.kind === "passed"), "cleanup failed or withheld; retain private manifests");
}

async function categories({ fixture: f, page }: Owner): Promise<Categories> {
  const schema = z.array(z.object({ id: z.uuid(), name: z.string() }));
  const income = schema.parse(await f.read(page, "/api/categories/income"))[0], expense = schema.parse(await f.read(page, "/api/categories/expense"))[0];
  ensure(income && expense, "onboarding categories"); return { income, expense };
}

function wholeState(f: LifecycleFixture) {
  ensure(f.owner, "owned state requires owner");
  const owner = sqlLiteral(f.owner);
  return f.sql(`SELECT jsonb_build_object('accounts',(SELECT COALESCE(jsonb_agg(to_jsonb(a) ORDER BY id),'[]') FROM accounts a WHERE user_id=${owner}),'categories',(SELECT COALESCE(jsonb_agg(to_jsonb(c) ORDER BY id),'[]') FROM categories c WHERE user_id=${owner}),'transactions',(SELECT COALESCE(jsonb_agg(to_jsonb(t) ORDER BY id),'[]') FROM transactions t WHERE user_id=${owner}),'claims',(SELECT COALESCE(jsonb_agg(to_jsonb(i) ORDER BY operation,idempotency_key),'[]') FROM idempotency_records i WHERE user_id=${owner}));`);
}

async function detail({ fixture: f, page }: Owner, id: string) {
  const value = await f.read(page, `/api/transactions/${id}`); ensure(isTransactionDetail(value), "detail boundary"); return value;
}

async function readWire(page: Page, path: string): Promise<Wire> {
  return awaitProof(page.evaluate(async (path) => {
    const response = await fetch(path, { cache: "no-store", signal: AbortSignal.timeout(10_000) });
    return { status: response.status, payload: await response.json() as unknown };
  }, path), "safe missing read");
}

function expectedAccount(f: LifecycleFixture, id: string) { const value = f.expected.get(id); ensure(value, "literal account absent"); return value; }
function applyEffects(f: LifecycleFixture, tuple: ReturnType<typeof financialTuple>, sign: bigint) {
  for (const [id, direction] of [[tuple.sourceAccountId, -BigInt(1)], [tuple.destinationAccountId, BigInt(1)]] as const) {
    if (!id) continue;
    const before = expectedAccount(f, id); f.expected.set(id, { ...before, balanceMinor: (BigInt(before.balanceMinor) + sign * direction * BigInt(tuple.amountMinor)).toString() });
  }
}

async function assertMoney({ fixture: f, page }: Owner) { assertLiteralAccounts([...f.expected.values()], (await f.management(page)).accounts); }

async function archive(owner: Owner, account: ManagedAccountResponse) {
  const { fixture: f, page } = owner, before = expectedAccount(f, account.id);
  const wire = await f.send(page, { method: "POST", path: `/api/accounts/${account.id}/archive`, body: { version: before.version, acknowledgedBalanceMinor: before.balanceMinor } });
  expect(wire.status).toBe(200); f.expected.set(account.id, { ...before, version: before.version + 1, archived: true }); await f.journal();
}

async function createOrdinary(owner: Owner, category: Categories, kind: Kind, source: string, destination: string, note: string, amountMinor = "100", occurredAt = new Date().toISOString()) {
  const { fixture: f, page } = owner;
  const body = { amountMinor, occurredAt, note, ...(kind !== "income" ? { sourceAccountId: source } : {}), ...(kind !== "expense" ? { destinationAccountId: destination } : {}), ...(kind !== "transfer" ? { categoryId: category[kind].id } : {}) };
  const wire = await f.send(page, { method: "POST", path: `/api/transactions/${kind}`, key: randomUUID(), body });
  expect(wire.status).toBe(201); const id = z.object({ id: z.uuid(), version: z.literal(1) }).parse(wire.payload).id;
  const expected = { type: kind, amountMinor, occurredAt: instant(occurredAt).toString(), sourceAccountId: kind === "income" ? null : source, destinationAccountId: kind === "expense" ? null : destination, categoryId: kind === "transfer" ? null : category[kind].id };
  expect(financialTuple(await detail(owner, id))).toEqual(expected); applyEffects(f, expected, BigInt(1)); await assertMoney(owner); return id;
}

function responseFor(page: Page, method: string, path: string) { return page.waitForResponse((response) => response.request().method() === method && new URL(response.url()).pathname === path); }

export async function runOwnershipJourneys(browser: Browser, info: TestInfo) {
  await withLifecycleFixture(browser, info, async ({ owner: first, secondOwner, step }) => {
    const a = await first.fixture.account(first.page, "primary private", "0", true);
    const firstNote = `${first.fixture.marker} primary private history`;
    const aEntry = await createOrdinary(first, await categories(first), "income", a.id, a.id, firstNote);
    const firstBaseline = wholeState(first.fixture);
    const second = await secondOwner();
    const b = await second.fixture.account(second.page, "secondary private", "0", true);
    const secondNote = `${second.fixture.marker} secondary private history`;
    const bEntry = await createOrdinary(second, await categories(second), "income", b.id, b.id, secondNote);
    const secondBaseline = wholeState(second.fixture);
    for (const [owner, own, foreign, foreignId, foreignNote] of [[first, a, b, bEntry, secondNote], [second, b, a, aEntry, firstNote]] as const) {
      await step(`R6 ${owner.fixture.marker} foreign and missing safe404 plus browser deep links`, async () => {
        await owner.page.goto("/settings/accounts");
        await expect(owner.page.getByRole("heading", { name: own.name, exact: true })).toBeVisible();
        await expect(owner.page.getByRole("heading", { name: foreign.name, exact: true })).toHaveCount(0);
        expect((await owner.fixture.management(owner.page)).accounts.map(({ id }) => id)).toEqual([own.id]);
        const controls: unknown[] = [];
        for (const target of [{ accountId: foreign.id, entryId: foreignId }, { accountId: randomUUID(), entryId: randomUUID() }]) {
          const probes: Mutation[] = [
            { method: "POST", path: `/api/accounts/${target.accountId}/archive`, body: { version: 1, acknowledgedBalanceMinor: "100" } },
            { method: "POST", path: `/api/accounts/${target.accountId}/unarchive`, body: { version: 1 } },
            { method: "PATCH", path: `/api/accounts/${target.accountId}/archived-metadata`, body: { version: 1, name: `${owner.fixture.marker} forbidden rename`, type: "cash" } },
            { method: "DELETE", path: `/api/accounts/${target.accountId}`, body: { version: 1 } },
          ];
          const errors = [];
          for (const probe of probes) {
            const wire = await owner.fixture.send(owner.page, probe); expect(wire.status).toBe(404);
            const safe = notFoundSchema.parse(wire.payload); expect(safe.fieldErrors).toEqual({});
            for (const secret of [foreign.id, foreign.name, foreignId, foreignNote]) expect(JSON.stringify(safe)).not.toContain(secret);
            errors.push({ code: safe.code, message: safe.message, fieldErrors: safe.fieldErrors });
            expect(wholeState(first.fixture)).toBe(firstBaseline); expect(wholeState(second.fixture)).toBe(secondBaseline);
          }
          const wire = await readWire(owner.page, `/api/transactions/${target.entryId}`); expect(wire.status).toBe(404);
          const safe = notFoundSchema.parse(wire.payload); expect(safe.fieldErrors).toEqual({});
          for (const secret of [foreign.name, foreign.id, foreignId, foreignNote]) expect(JSON.stringify(safe)).not.toContain(secret);
          errors.push({ code: safe.code, message: safe.message, fieldErrors: safe.fieldErrors }); controls.push(errors);
          await owner.page.goto(`/transactions/${target.entryId}/edit?returnTo=%2Ftransactions`);
          await expect(owner.page.getByRole("button", { name: "บันทึกการแก้ไข", exact: true })).toHaveCount(0);
          await expect(owner.page.locator("main").getByRole("alert")).toBeVisible();
          const text = await owner.page.locator("main").innerText();
          for (const secret of [foreign.name, foreign.id, foreignId, foreignNote]) expect(text).not.toContain(secret);
          await owner.page.goto(`/reconciliation?accountId=${target.accountId}`);
          await expect(owner.page.getByLabel("บัญชี", { exact: true }).locator('[data-slot="select-value"]')).toHaveText("เลือกบัญชี");
          expect(wholeState(first.fixture)).toBe(firstBaseline); expect(wholeState(second.fixture)).toBe(secondBaseline);
        }
        expect(controls[0]).toEqual(controls[1]);
        owner.fixture.record("R6.cross-owner-safe404", { realOwners: 2, foreignAndMissingMatch: true, wholeProtectedStateUnchanged: true });
      });
    }
  });
}

async function editThroughBrowser(owner: Owner, category: Categories, id: string, body: UpdateTransactionRequest) {
  const { page, fixture: f } = owner;
  const previous = await detail(owner, id);
  await page.goto(`/transactions/${id}/edit?returnTo=%2Ftransactions`);
  await page.getByRole("button", { name: body.type === "income" ? "รายรับ" : body.type === "expense" ? "รายจ่าย" : "โอนเงิน", exact: true }).click();
  if (body.sourceAccountId) await chooseOption(page, page.getByLabel("บัญชีต้นทาง", { exact: true }), body.sourceAccountId);
  if (body.destinationAccountId) await chooseOption(page, page.getByLabel("บัญชีปลายทาง", { exact: true }), body.destinationAccountId);
  if (body.type !== "transfer") await chooseOption(page, page.getByLabel(body.type === "income" ? "หมวดรายรับ" : "หมวดรายจ่าย", { exact: true }), body.type === "income" ? category.income.id : category.expense.id);
  await page.getByLabel("จำนวนเงิน (บาท)", { exact: true }).fill((BigInt(body.amountMinor) / BigInt(100)).toString() + "." + (BigInt(body.amountMinor) % BigInt(100)).toString().padStart(2, "0"));
  await page.getByLabel("หมายเหตุ (ไม่บังคับ)", { exact: true }).fill(body.note ?? "");
  const saved = responseFor(page, "PATCH", `/api/transactions/${id}`);
  await page.getByRole("button", { name: "บันทึกการแก้ไข", exact: true }).click();
  const response = await saved; expect(response.status()).toBe(200);
  const current = await detail(owner, id);
  expect(financialTuple(current)).toEqual({ type: body.type, amountMinor: body.amountMinor, sourceAccountId: body.sourceAccountId ?? null, destinationAccountId: body.destinationAccountId ?? null, categoryId: body.categoryId ?? null, occurredAt: instant(body.occurredAt).toString() });
  expect(current.version).toBe(body.version + 1);
  applyEffects(f, financialTuple(previous), -BigInt(1)); applyEffects(f, financialTuple(current), BigInt(1)); await assertMoney(owner); return current;
}

const sqlTransactionSchema = z.object({ id: z.uuid(), owner: z.uuid(), type: z.string(), amountMinor: z.string(), sourceAccountId: z.string().nullable(), destinationAccountId: z.string().nullable(), categoryId: z.string().nullable(), occurredAt: z.string(), note: z.string().nullable(), version: z.number(), deletedAt: z.string().nullable(), undoExpiresAt: z.string().nullable(), undoTokenHash: z.string().nullable() });
function transactionRow(f: LifecycleFixture, id: string) {
  const rows = z.array(sqlTransactionSchema).parse(JSON.parse(f.sql(`SELECT COALESCE(jsonb_agg(jsonb_build_object('id',id,'owner',user_id,'type',type,'amountMinor',amount_minor::text,'sourceAccountId',source_account_id,'destinationAccountId',destination_account_id,'categoryId',category_id,'occurredAt',to_char(occurred_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),'note',note,'version',version,'deletedAt',deleted_at,'undoExpiresAt',undo_expires_at,'undoTokenHash',encode(undo_token_hash,'hex'))),'[]') FROM transactions WHERE user_id=${sqlLiteral(f.owner ?? "")} AND id=${sqlLiteral(id)};`)));
  expect(rows).toHaveLength(1); return rows[0];
}

function assertStoredTuple(owner: Owner, id: string, expected: ReturnType<typeof financialTuple>, version: number, deleted: boolean) {
  const row = transactionRow(owner.fixture, id);
  expect({ type: row.type, amountMinor: row.amountMinor, sourceAccountId: row.sourceAccountId, destinationAccountId: row.destinationAccountId, categoryId: row.categoryId, occurredAt: instant(row.occurredAt).toString() }).toEqual(expected);
  expect(row.owner).toBe(owner.fixture.owner); expect(row.version).toBe(version);
  if (deleted) { expect(row.deletedAt).not.toBeNull(); expect(row.undoExpiresAt).not.toBeNull(); expect(row.undoTokenHash).toMatch(/^[a-f0-9]{64}$/); }
  else { expect(row.deletedAt).toBeNull(); expect(row.undoExpiresAt).toBeNull(); expect(row.undoTokenHash).toBeNull(); }
}

export async function runArchivedHistoryJourneys(browser: Browser, info: TestInfo) {
  await withLifecycleFixture(browser, info, async ({ owner, step }) => {
    const { fixture: f, page } = owner;
    await f.account(page, "history active reserve", "0", true); const category = await categories(owner);
    for (const [from, to] of [["income", "expense"], ["income", "transfer"], ["expense", "income"], ["expense", "transfer"], ["transfer", "income"], ["transfer", "expense"]] as const) {
      await step(`R6 archived conversion ${from} to ${to} with original-set replacement guard`, async () => {
        const a = await f.account(page, `${from} ${to} original A`, "0"), b = await f.account(page, `${from} ${to} original B`, "0");
        const active = await f.account(page, `${from} ${to} active`, "0"), unrelated = await f.account(page, `${from} ${to} unrelated archive`, "0");
        const note = `${f.marker} ${from} to ${to}`, occurredAt = new Date().toISOString();
        const id = await createOrdinary(owner, category, from, a.id, from === "transfer" ? b.id : a.id, note, "100", occurredAt);
        await archive(owner, a); if (from === "transfer") await archive(owner, b); await archive(owner, unrelated);
        const kept = from === "transfer" ? b.id : a.id;
        const converted: UpdateTransactionRequest = { type: to, amountMinor: "150", occurredAt, version: 1, note: `${note} converted`, ...(to === "income" ? { destinationAccountId: kept, categoryId: category.income.id } : to === "expense" ? { sourceAccountId: kept, categoryId: category.expense.id } : from === "income" ? { sourceAccountId: kept, destinationAccountId: active.id } : { sourceAccountId: active.id, destinationAccountId: kept }) };
        const current = await editThroughBrowser(owner, category, id, converted);
        expect(current.sourceAccountArchived || current.destinationAccountArchived).toBe(true);
        const keptRole = current.sourceAccountId === kept ? "sourceAccountId" : "destinationAccountId";
        const replacement = await f.account(page, `${from} ${to} second active`, "0");
        const replaced = { ...converted, [keptRole]: replacement.id, version: 2, note: `${note} active replacement` };
        const after = await editThroughBrowser(owner, category, id, replaced);
        expect(after.sourceAccountArchived).toBe(false); expect(after.destinationAccountArchived).toBe(false);
        const before = wholeState(f);
        for (const forbidden of [kept, unrelated.id]) {
          const rejected = await f.send(page, { method: "PATCH", path: `/api/transactions/${id}`, body: { ...replaced, [keptRole]: forbidden, version: 3 } });
          expect(rejected.status).toBe(422); expect(wholeState(f)).toBe(before); await assertMoney(owner);
        }
        assertStoredTuple(owner, id, financialTuple(after), 3, false);
        f.record(`R6.conversion.${from}-${to}`, { conversion: 200, activeReplacement: 200, formerAndUnrelatedRejected: true, exactStoredTuple: true });
      });
    }
    await step("R6 Transfer keeps both archived originals and swaps their roles", async () => {
      const a = await f.account(page, "swap original A", "0"), b = await f.account(page, "swap original B", "0");
      const occurredAt = new Date().toISOString(), note = `${f.marker} both archived swap`;
      const id = await createOrdinary(owner, category, "transfer", a.id, b.id, note, "100", occurredAt);
      await archive(owner, a); await archive(owner, b);
      const swapped = await editThroughBrowser(owner, category, id, { type: "transfer", sourceAccountId: b.id, destinationAccountId: a.id, amountMinor: "100", occurredAt, version: 1, note });
      expect(swapped.sourceAccountArchived).toBe(true); expect(swapped.destinationAccountArchived).toBe(true); assertStoredTuple(owner, id, financialTuple(swapped), 2, false);
      f.record("R6.transfer-both-originals-swap", { bothArchived: true, exactStoredRoles: true });
    });
    for (const kind of ["income", "expense", "transfer", "adjustment"] as const) {
      await step(`R6 archived ${kind} exact Delete Undo and immutable Adjustment`, async () => {
        const a = await f.account(page, `${kind} Delete Undo A`, "0"), b = await f.account(page, `${kind} Delete Undo B`, "0");
        const occurredAt = new Date().toISOString(), note = `${f.marker} archived Delete Undo ${kind}`;
        let id: string;
        if (kind === "adjustment") {
          const wire = await f.send(page, { method: "POST", path: `/api/accounts/${a.id}/reconciliations`, key: randomUUID(), body: { actualBalanceMinor: "100", occurredAt, reason: note } });
          expect(wire.status).toBe(201); ensure(isReconciliationResult(wire.payload) && wire.payload.status === "created", "created Adjustment boundary"); id = wire.payload.adjustment.id;
          expect(wire.payload).toMatchObject({ calculatedBalanceMinor: "0", actualBalanceMinor: "100", differenceMinor: "100" });
          const before = expectedAccount(f, a.id); f.expected.set(a.id, { ...before, balanceMinor: "100" });
        } else id = await createOrdinary(owner, category, kind, a.id, kind === "transfer" ? b.id : a.id, note, "100", occurredAt);
        await archive(owner, a); if (kind === "transfer") await archive(owner, b);
        const expected = { type: kind, amountMinor: "100", sourceAccountId: kind === "income" || kind === "adjustment" ? null : a.id, destinationAccountId: kind === "expense" ? null : kind === "transfer" ? b.id : a.id, categoryId: kind === "income" || kind === "expense" ? category[kind].id : null, occurredAt: instant(occurredAt).toString() };
        const original = await detail(owner, id); expect(financialTuple(original)).toEqual(expected); expect(original.version).toBe(1); assertStoredTuple(owner, id, expected, 1, false);
        await page.goto(`/transactions?accountId=${a.id}&search=${encodeURIComponent(note)}`);
        const row = page.getByRole("listitem").filter({ hasText: note }); await expect(row).toHaveCount(1); await expect(row).toContainText(`${a.name} (เก็บถาวร)`);
        await page.getByLabel("บัญชี", { exact: true }).click(); await expect(page.getByRole("option").and(page.locator(`[data-value="${a.id}"]`))).toContainText("เก็บถาวร"); await page.keyboard.press("Escape");
        await row.getByRole("button", { name: /^ลบรายการ/ }).click();
        const deleting = responseFor(page, "DELETE", `/api/transactions/${id}`);
        await page.getByRole("button", { name: "ยืนยันลบ", exact: true }).click(); const deleted = await deleting; expect(deleted.status()).toBe(200);
        const receipt = z.object({ undoToken: z.string().min(1), undoExpiresAt: z.string(), serverTime: z.string() }).parse(await deleted.json());
        expect(instant(receipt.undoExpiresAt)).toBeGreaterThan(instant(receipt.serverTime));
        assertStoredTuple(owner, id, expected, 2, true); applyEffects(f, expected, -BigInt(1)); await assertMoney(owner); await expect(row).toHaveCount(0);
        const undo = page.locator(`button[aria-describedby="undo-summary-${id}"]`); await expect(undo).toBeVisible();
        const undoing = responseFor(page, "POST", "/api/transactions/undo"); await undo.click(); const undone = await undoing; expect(undone.status()).toBe(200);
        const restored: unknown = await undone.json(); ensure(isTransactionDetail(restored), "Undo detail boundary"); expect(restored.id).toBe(id);
        expect(financialTuple(restored)).toEqual(expected); expect(restored.version).toBe(3); expect(restored.note).toBe(note);
        expect(restored.sourceAccountArchived).toBe(expected.sourceAccountId !== null); expect(restored.destinationAccountArchived).toBe(expected.destinationAccountId !== null);
        assertStoredTuple(owner, id, expected, 3, false); applyEffects(f, expected, BigInt(1)); await assertMoney(owner); await expect(row).toHaveCount(1);
        await page.goto("/transactions/new?type=income"); await expect(page.getByRole("region", { name: "รายการล่าสุด", exact: true }).getByRole("listitem").filter({ hasText: note })).toContainText(a.name);
        if (kind === "adjustment") {
          await page.goto(`/transactions/${id}/edit?returnTo=%2Ftransactions`); await expect(page.getByRole("heading", { name: "แก้เหตุผล Adjustment", exact: true })).toBeVisible();
          await expect(page.getByLabel("จำนวนเงิน (บาท)", { exact: true })).toHaveCount(0); await expect(page.getByRole("combobox")).toHaveCount(0);
          const reason = `${note} reason only`; await page.getByLabel("เหตุผล", { exact: true }).fill(reason);
          const saving = responseFor(page, "PATCH", `/api/transactions/${id}/adjustment-reason`);
          await page.getByRole("button", { name: "บันทึกเหตุผล", exact: true }).click(); const saved = await saving; expect(saved.status()).toBe(200);
          expect(saved.request().postDataJSON()).toEqual({ version: 3, reason }); expect((await detail(owner, id)).note).toBe(reason); assertStoredTuple(owner, id, expected, 4, false); await assertMoney(owner);
          const before = wholeState(f), ordinary = { type: "income", destinationAccountId: a.id, categoryId: category.income.id, amountMinor: "100", occurredAt, version: 4, note: reason };
          for (const body of [{ ...ordinary, amountMinor: "101" }, { ...ordinary, destinationAccountId: b.id }, { ...ordinary, occurredAt: new Date(Date.parse(occurredAt) - 1000).toISOString() }, ordinary, { ...ordinary, type: "expense", sourceAccountId: a.id, destinationAccountId: undefined, categoryId: category.expense.id }, { type: "transfer", sourceAccountId: a.id, destinationAccountId: b.id, amountMinor: "100", occurredAt, version: 4, note: reason }]) {
            expect((await f.send(page, { method: "PATCH", path: `/api/transactions/${id}`, body })).status).toBe(422); expect(wholeState(f)).toBe(before);
          }
        }
        f.record(`R6.archived-delete-undo.${kind}`, { exactTuple: true, versions: "1,2,3", exactRowsAndBalances: true, reasonOnlyAndForbiddenChanges: kind === "adjustment" });
      });
    }
  });
}

async function openLifecycle(page: Page, account: ManagedAccountResponse, action: "archive" | "delete") {
  await page.goto("/settings/accounts");
  await page.getByRole("button", { name: `${action === "archive" ? "เก็บบัญชี" : "ลบถาวร"} ${account.name}`, exact: true }).click();
}

async function confirmLifecycle(page: Page, id: string, action: "archive" | "delete", status: number) {
  const response = responseFor(page, action === "archive" ? "POST" : "DELETE", `/api/accounts/${id}${action === "archive" ? "/archive" : ""}`);
  await page.getByRole("button", { name: action === "archive" ? "ยืนยันเก็บบัญชี" : "ยืนยันลบบัญชีถาวร", exact: true }).click();
  const wire = await response; expect(wire.status()).toBe(status); return wire;
}

async function lastActivePairs(owner: Owner, remote: Page, step: Scope["step"]) {
  const { fixture: f, page } = owner;
  for (const [first, second] of [["archive", "archive"], ["archive", "delete"], ["delete", "delete"]] as const) {
    await step(`R7 serial two-context last-active ${first} then ${second}`, async () => {
      const previous = [...f.expected.values()];
      const a = await f.account(page, `${first} ${second} first`, "0"), b = await f.account(page, `${first} ${second} second`, "0");
      for (const account of previous) {
        expect((await f.send(page, { method: "DELETE", path: `/api/accounts/${account.id}`, body: { version: account.version } })).status).toBe(204); f.expected.delete(account.id);
      }
      await openLifecycle(page, a, first); await openLifecycle(remote, b, second);
      await confirmLifecycle(page, a.id, first, first === "archive" ? 200 : 204);
      if (first === "archive") f.expected.set(a.id, { ...expectedAccount(f, a.id), version: 2, archived: true }); else f.expected.delete(a.id);
      const beforeLoser = wholeState(f);
      const loser = await confirmLifecycle(remote, b.id, second, 422);
      expect(await loser.json()).toMatchObject({ fieldErrors: { accountId: ["last_active"] } });
      expect(wholeState(f)).toBe(beforeLoser); await expect(remote.getByRole("alertdialog")).toContainText("อย่างน้อยหนึ่งบัญชี");
      await remote.getByRole("button", { name: "ยกเลิก", exact: true }).click();
      const snapshot = await f.management(page); assertLiteralAccounts([...f.expected.values()], snapshot.accounts);
      expect(snapshot.accounts.filter(({ archived }) => !archived).map(({ id }) => id)).toEqual([b.id]);
      f.record(`R7.last-active.${first}-${second}`, { independentContexts: 2, serialCommands: true, loser: 422, wholeLoserStateUnchanged: true });
    });
  }
}

async function lostLifecycle(owner: Owner, step: Scope["step"]) {
  const { fixture: f, page } = owner;
  for (const action of ["archive", "delete"] as const) {
    await step(`R7 forwarded ${action} commit response loss requires current read without replay`, async () => {
      const account = await f.account(page, `lost ${action}`, "0");
      await openLifecycle(page, account, action);
      const path = `/api/accounts/${account.id}${action === "archive" ? "/archive" : ""}`, held = await f.hold(page, path, "loss");
      try {
        await page.getByRole("button", { name: action === "archive" ? "ยืนยันเก็บบัญชี" : "ยืนยันลบบัญชีถาวร", exact: true }).click();
        expect((await awaitProof(held.committed, `real forwarded ${action} commit`)).status).toBe(action === "archive" ? 200 : 204);
        if (action === "archive") f.expected.set(account.id, { ...expectedAccount(f, account.id), version: 2, archived: true }); else f.expected.delete(account.id);
        const committed = wholeState(f); held.release();
        await expect(page.getByRole("button", { name: "ตรวจสถานะบัญชี", exact: true })).toBeVisible();
        await expect(page.getByRole("button", { name: action === "archive" ? "ยืนยันเก็บบัญชี" : "ยืนยันลบบัญชีถาวร", exact: true })).toBeDisabled();
        const reading = responseFor(page, "GET", "/api/accounts/management");
        await page.getByRole("button", { name: "ตรวจสถานะบัญชี", exact: true }).click();
        const read = await reading; expect(read.status()).toBe(200); const current: unknown = await read.json(); ensure(isManagedAccounts(current), "recovery current management boundary");
        const target = current.accounts.find(({ id }) => id === account.id);
        if (action === "archive") { expect(target).toMatchObject({ archived: true, version: 2, balanceMinor: "0" }); await expect(page.getByRole("alertdialog")).toContainText("เก็บไว้"); }
        else { expect(target).toBeUndefined(); await expect(page.getByRole("alertdialog")).toContainText("ไม่พบบัญชีในข้อมูลล่าสุด"); }
        await page.getByRole("button", { name: action === "archive" ? "ใช้ข้อมูลล่าสุดเพื่อตัดสินใจใหม่" : "รับทราบข้อมูลล่าสุด", exact: true }).click();
        if (action === "archive") await page.getByRole("button", { name: "ยกเลิก", exact: true }).click();
        expect(held.attempts).toHaveLength(1); expect(wholeState(f)).toBe(committed); await assertMoney(owner);
        f.record(`R7.loss.${action}`, { forwardedRealCommit: true, mutationAttempts: 1, currentReadBeforeExplicitDecision: true, noReplay: true });
      } finally { await held.close(); }
    });
  }
}

async function retainedNoop(owner: Owner, remote: Page) {
  const { fixture: f, page } = owner;
  const account = await f.account(page, "retained no-op", "0"), reason = `${f.marker} immutable no-op`;
  await page.goto(`/reconciliation?accountId=${account.id}`);
  await page.getByLabel("ยอดเงินจริง (บาท)", { exact: true }).fill("0.00"); await page.getByLabel("เหตุผล", { exact: true }).fill(reason);
  const label = await page.getByLabel("บัญชี", { exact: true }).textContent(), timeOrigin = await page.evaluate(() => performance.timeOrigin);
  const path = `/api/accounts/${account.id}/reconciliations`, held = await f.hold(page, path, "loss");
  try {
    await page.getByRole("button", { name: "บันทึกยอดจริง", exact: true }).click();
    const original = await awaitProof(held.committed, "no-op original receipt"); expect(original.status).toBe(200);
    ensure(isReconciliationResult(original.payload) && original.payload.status === "no-op", "no-op receipt boundary");
    expect(original.payload).toMatchObject({ calculatedBalanceMinor: "0", actualBalanceMinor: "0", differenceMinor: "0", adjustment: null }); held.release();
    await expect(page.getByRole("button", { name: "ตรวจผล / ลองอีกครั้งด้วยคำขอเดิม", exact: true })).toBeVisible();
    await page.getByRole("link", { name: "กลับหน้าบัญชี", exact: true }).click();
    await archive({ fixture: f, page: remote }, account);
    const beforeReplay = wholeState(f);
    const active = (await f.management(remote)).accounts.find(({ archived }) => !archived); ensure(active, "active return link");
    await page.locator(`a[href="/reconciliation?accountId=${active.id}"]`).click();
    await expect(page.getByLabel("บัญชี", { exact: true })).toHaveText(label ?? ""); await expect(page.getByLabel("บัญชี", { exact: true })).toBeDisabled();
    expect(await page.evaluate(() => performance.timeOrigin)).toBe(timeOrigin);
    const replaying = responseFor(page, "POST", path);
    await page.getByRole("button", { name: "ตรวจผล / ลองอีกครั้งด้วยคำขอเดิม", exact: true }).click();
    const replay = await replaying; expect(replay.status()).toBe(200); expect(await replay.json()).toEqual(original.payload);
    expect(held.attempts).toHaveLength(2); expect(held.attempts[0].key).toBeTruthy(); expect(held.attempts[1]).toEqual(held.attempts[0]);
    expect(wholeState(f)).toBe(beforeReplay);
    expect(f.sql(`SELECT count(*) FROM transactions WHERE user_id=${sqlLiteral(f.owner ?? "")} AND (source_account_id=${sqlLiteral(account.id)} OR destination_account_id=${sqlLiteral(account.id)});`)).toBe("0");
    expect(f.sql(`SELECT first_used_at IS NULL FROM accounts WHERE id=${sqlLiteral(account.id)} AND user_id=${sqlLiteral(f.owner ?? "")};`)).toBe("t"); await assertMoney(owner);
    f.record("R7.retained-noop", { sameKeyBodyReceipt: true, sameDocumentProviderLifetime: true, zeroAdjustment: true, replayAfterArchive: true, wholeStateUnchanged: true });
  } finally { await held.close(); }
}

async function selectedOption(page: Page, field: string, expected: string, forbidden: string, present: string) {
  const trigger = page.getByLabel(field, { exact: true }); await expect(trigger).toBeEnabled(); await trigger.click();
  await expect(trigger).toHaveAttribute("aria-expanded", "true");
  await expect(trigger).toHaveAttribute("aria-controls", /.+/);
  const listId = await trigger.getAttribute("aria-controls"); ensure(listId, "selected option controlled list");
  const list = page.locator(`[id="${listId}"]`);
  await expect(list.getByRole("option").and(page.locator(`[data-value="${forbidden}"]`))).toHaveCount(0);
  await expect(list.getByRole("option").and(page.locator(`[data-value="${present}"]`))).toBeVisible();
  await expect(list.getByRole("option", { selected: true })).toHaveAttribute("data-value", expected);
  await page.keyboard.press("Escape");
  await expect(trigger).toHaveAttribute("aria-expanded", "false");
  await expect(list).toBeHidden();
}

async function staleSelectors(owner: Owner, remote: Page, step: Scope["step"]) {
  const { fixture: f, page } = owner, category = await categories(owner);
  for (const kind of ["expense", "transfer-source", "transfer-destination", "reconciliation"] as const) {
    await step(`R8 stale ${kind} raw draft zero effects and exact fresh selection`, async () => {
      const stale = await f.account(remote, `${kind} stale`, "1000"), peer = await f.account(remote, `${kind} preference peer`, "1000");
      const reserve = (await f.management(remote)).accounts.find((account) => !account.archived && account.id !== stale.id && account.id !== peer.id); ensure(reserve, "active preference seed destination");
      const type = kind.startsWith("transfer") ? "transfer" : kind;
      if (type === "expense") {
        await createOrdinary(owner, category, "expense", peer.id, peer.id, `${f.marker} older expense preference`, "1");
        await createOrdinary(owner, category, "expense", stale.id, stale.id, `${f.marker} latest expense preference`, "1");
      } else if (type === "transfer") {
        await createOrdinary(owner, category, "transfer", peer.id, reserve.id, `${f.marker} older ${kind} preference`, "1");
        await createOrdinary(owner, category, "transfer", kind === "transfer-source" ? stale.id : peer.id, kind === "transfer-destination" ? stale.id : peer.id, `${f.marker} latest ${kind} preference`, "1");
      }
      await page.goto(type === "reconciliation" ? `/reconciliation?accountId=${stale.id}` : `/transactions/new?type=${type}`);
      const accountField = kind === "transfer-destination" ? "บัญชีปลายทาง" : kind === "reconciliation" ? "บัญชี" : "บัญชีต้นทาง";
      await chooseOption(page, page.getByLabel(accountField, { exact: true }), stale.id);
      if (type === "transfer") await chooseOption(page, page.getByLabel(kind === "transfer-destination" ? "บัญชีต้นทาง" : "บัญชีปลายทาง", { exact: true }), peer.id);
      if (type === "expense") await chooseOption(page, page.getByLabel("หมวดรายจ่าย", { exact: true }), category.expense.id);
      const amountLabel = type === "reconciliation" ? "ยอดเงินจริง (บาท)" : "จำนวนเงิน (บาท)", noteLabel = type === "reconciliation" ? "เหตุผล" : "หมายเหตุ (ไม่บังคับ)";
      const note = `${f.marker} ${kind} raw draft\n  keep spaces  `, amount = type === "reconciliation" ? "12.00" : "1.00";
      await page.getByLabel(amountLabel, { exact: true }).fill(amount); await page.getByLabel(noteLabel, { exact: true }).fill(note);
      const accountText = await page.getByLabel(accountField, { exact: true }).textContent();
      await archive({ fixture: f, page: remote }, stale); const before = wholeState(f);
      const path = type === "reconciliation" ? `/api/accounts/${stale.id}/reconciliations` : `/api/transactions/${type}`, rejecting = responseFor(page, "POST", path);
      await page.getByRole("button", { name: type === "expense" ? "บันทึกรายจ่าย" : type === "transfer" ? "บันทึกการโอนเงิน" : "บันทึกยอดจริง", exact: true }).click();
      const rejected = await rejecting; expect(rejected.status()).toBe(422);
      await expect(page.getByLabel(noteLabel, { exact: true })).toHaveValue(note); await expect(page.getByLabel(amountLabel, { exact: true })).toHaveValue(amount);
      await expect(page.getByLabel(accountField, { exact: true })).toHaveText(accountText ?? ""); expect(wholeState(f)).toBe(before); await assertMoney(owner);
      await page.goto(type === "reconciliation" ? `/reconciliation?accountId=${stale.id}` : `/transactions/new?type=${type}`);
      if (type === "reconciliation") {
        await expect(page.getByText("บัญชีจากลิงก์ใช้ไม่ได้", { exact: true })).toBeVisible();
        await selectedOption(page, "บัญชี", "", stale.id, peer.id); await expect(page.getByLabel("บัญชี", { exact: true }).locator('[data-slot="select-value"]')).toHaveText("เลือกบัญชี");
      } else {
        expect(await f.read(page, `/api/transactions/form-preferences?type=${type}`)).toMatchObject({ lastAccountId: peer.id });
        await selectedOption(page, "บัญชีต้นทาง", peer.id, stale.id, peer.id);
        if (type === "transfer") await selectedOption(page, "บัญชีปลายทาง", "", stale.id, peer.id);
      }
      expect(wholeState(f)).toBe(before);
      f.record(`R8.stale.${kind}`, { rejected: 422, rawDraftPreserved: true, exactSQLUnchanged: true, exactPreferenceOrInvalidDeepLink: true });
    });
  }
}

function baht(minor: string) {
  const value = BigInt(minor), magnitude = value < BigInt(0) ? -value : value;
  const whole = (magnitude / BigInt(100)).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `${value < BigInt(0) ? "−" : ""}฿${whole}.${(magnitude % BigInt(100)).toString().padStart(2, "0")}`;
}

async function controlledExcludedIncome(owner: Owner, accountId: string, categoryId: string, amount: string, at: string, note: string) {
  const { fixture: f } = owner; ensure(f.owner, "controlled fixture owner");
  const id = randomUUID();
  f.writes.push({ method: "POST", path: "fixture/controlled-excluded-income", body: { id, accountId, categoryId, amount, at, note } }); await f.journal();
  f.sql(`INSERT INTO transactions(id,user_id,type,amount_minor,destination_account_id,category_id,occurred_at,note) SELECT ${sqlLiteral(id)},${sqlLiteral(f.owner)},'income',${sqlLiteral(amount)}::bigint,a.id,c.id,${sqlLiteral(at)}::timestamptz,${sqlLiteral(note)} FROM accounts a JOIN categories c ON c.user_id=a.user_id WHERE a.id=${sqlLiteral(accountId)} AND a.user_id=${sqlLiteral(f.owner)} AND c.id=${sqlLiteral(categoryId)};`);
  expect(transactionRow(f, id)).toMatchObject({ owner: f.owner, type: "income", amountMinor: amount, destinationAccountId: accountId, note, version: 1 });
  return id;
}

async function mixedAsOf(owner: Owner) {
  const { fixture: f, page } = owner, category = await categories(owner);
  const a = await f.account(page, "asOf active", "1000"), b = await f.account(page, "asOf archived positive", "500"), negative = await f.account(page, "asOf archived negative", "-1000");
  await createOrdinary(owner, category, "income", a.id, a.id, `${f.marker} asOf included income`, "200");
  await createOrdinary(owner, category, "expense", a.id, a.id, `${f.marker} asOf included expense`, "300");
  await createOrdinary(owner, category, "transfer", a.id, b.id, `${f.marker} asOf included transfer`, "100");
  const adjustment = await f.send(page, { method: "POST", path: `/api/accounts/${b.id}/reconciliations`, key: randomUUID(), body: { actualBalanceMinor: "550", occurredAt: new Date().toISOString(), reason: `${f.marker} asOf included negative adjustment` } });
  expect(adjustment.status).toBe(201); ensure(isReconciliationResult(adjustment.payload) && adjustment.payload.status === "created", "mixed Adjustment receipt");
  expect(adjustment.payload).toMatchObject({ calculatedBalanceMinor: "600", actualBalanceMinor: "550", differenceMinor: "-50" }); f.expected.set(b.id, { ...expectedAccount(f, b.id), balanceMinor: "550" });
  await archive(owner, b); await archive(owner, negative);
  const future = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
  const futureId = await controlledExcludedIncome(owner, a.id, category.income.id, "23", future, `${f.marker} controlled future excluded`);
  const beforeTrackingId = await controlledExcludedIncome(owner, a.id, category.income.id, "7", "2026-09-23T16:59:59.999999Z", `${f.marker} controlled pretracking excluded`);
  const deletedAt = new Date().toISOString();
  const deleted = await createOrdinary(owner, category, "expense", a.id, a.id, `${f.marker} asOf deleted excluded`, "13", deletedAt);
  expect((await f.send(page, { method: "DELETE", path: `/api/transactions/${deleted}`, body: { version: 1 } })).status).toBe(200);
  f.writes.push({ method: "PATCH", path: "fixture/controlled-tombstone-retention", body: { id: deleted, version: 2, note: `${f.marker} asOf deleted excluded`, retention: "24 hours" } }); await f.journal();
  expect(f.sql(`UPDATE transactions SET undo_expires_at=deleted_at+interval '24 hours' WHERE id=${sqlLiteral(deleted)} AND user_id=${sqlLiteral(f.owner ?? "")} AND version=2 AND note=${sqlLiteral(`${f.marker} asOf deleted excluded`)} AND deleted_at IS NOT NULL AND octet_length(undo_token_hash)=32 RETURNING id;`)).toBe(deleted);
  f.expected.set(a.id, { ...expectedAccount(f, a.id), balanceMinor: "800" }); assertStoredTuple(owner, deleted, { type: "expense", amountMinor: "13", sourceAccountId: a.id, destinationAccountId: null, categoryId: category.expense.id, occurredAt: instant(deletedAt).toString() }, 2, true);
  const note = `${f.marker} asOf browser invalidation trigger`, id = await createOrdinary(owner, category, "income", a.id, a.id, note, "47");
  await page.goto(`/transactions?search=${encodeURIComponent(note)}`);
  const row = page.getByRole("listitem").filter({ hasText: note }); await row.getByRole("button", { name: /^ลบรายการ/ }).click();
  const deleting = responseFor(page, "DELETE", `/api/transactions/${id}`); await page.getByRole("button", { name: "ยืนยันลบ", exact: true }).click(); expect((await deleting).status()).toBe(200);
  f.expected.set(a.id, { ...expectedAccount(f, a.id), balanceMinor: "800" });
  const undo = page.locator(`button[aria-describedby="undo-summary-${id}"]`); await expect(undo).toBeVisible();
  await page.getByRole("navigation", { name: "เมนูหลัก", exact: true }).getByRole("link", { name: "หน้าแรก", exact: true }).click();
  const beforeTotal = [...f.expected.values()].reduce((sum, account) => sum + BigInt(account.balanceMinor), BigInt(0)).toString();
  await expect(page.getByLabel(`ยอดเงินรวม ${baht(beforeTotal)}`, { exact: true })).toBeVisible();
  const lowerBound = f.sql(`SELECT to_char(clock_timestamp() AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"');`);
  const current = responseFor(page, "GET", "/api/accounts/management"), undoing = responseFor(page, "POST", "/api/transactions/undo");
  await undo.click(); expect((await undoing).status()).toBe(200);
  const response = await current; expect(response.status()).toBe(200); const admitted: unknown = await response.json(); ensure(isManagedAccounts(admitted), "Dashboard admitted management boundary");
  f.expected.set(a.id, { ...expectedAccount(f, a.id), balanceMinor: "847" });
  assertLiteralAccounts([...f.expected.values()], admitted.accounts);
  expect(admitted.accounts.find(({ id }) => id === a.id)).toMatchObject({ balanceMinor: "847", archived: false });
  expect(admitted.accounts.find(({ id }) => id === b.id)).toMatchObject({ balanceMinor: "550", archived: true });
  expect(admitted.accounts.find(({ id }) => id === negative.id)).toMatchObject({ balanceMinor: "-1000", archived: true });
  expect(instant(admitted.asOf)).toBeGreaterThanOrEqual(instant(lowerBound)); expect(instant(admitted.asOf)).toBeLessThan(instant(future));
  const expectedTotal = [...f.expected.values()].reduce((sum, account) => sum + BigInt(account.balanceMinor), BigInt(0)).toString();
  await expect(page.getByLabel(`ยอดเงินรวม ${baht(expectedTotal)}`, { exact: true })).toBeVisible();
  for (const archived of [false, true]) {
    const group = page.getByRole("list", { name: archived ? "บัญชีที่เก็บไว้" : "บัญชีที่ใช้งาน", exact: true });
    const planned = [...f.expected.values()].filter((account) => account.archived === archived); await expect(group.getByRole("listitem")).toHaveCount(planned.length);
    for (const account of planned) {
      const name = admitted.accounts.find(({ id }) => id === account.id)?.name; ensure(name, "admitted account label");
      const card = group.getByRole("listitem").filter({ hasText: name }); await expect(card).toHaveCount(1); await expect(card).toContainText(baht(account.balanceMinor));
    }
  }
  expect(transactionRow(f, futureId).deletedAt).toBeNull(); expect(transactionRow(f, beforeTrackingId).deletedAt).toBeNull();
  const retainedTombstone = transactionRow(f, deleted);
  ensure(retainedTombstone.deletedAt && retainedTombstone.undoExpiresAt, "mixed corpus retains its deleted row at admitted AsOf");
  expect(instant(retainedTombstone.deletedAt)).toBeLessThanOrEqual(instant(admitted.asOf));
  expect(instant(admitted.asOf)).toBeLessThan(instant(retainedTombstone.undoExpiresAt));
  f.record("R8.mixed-asof-admitted-dashboard", { activeLiteral: "847", archivedPositiveLiteral: "550", archivedNegativeLiteral: "-1000", exactAllAccountTotal: expectedTotal, actualAdmittedAsOf: admitted.asOf, excludedFutureDeletedPretracking: true, corpusProvenance: "controlled owned SQL future/pretracking and guarded tombstone retention; actual browser Undo invalidation and management response" }, "controlled-browser");
}

async function accountsReadFailure(owner: Owner) {
  const { fixture: f, page } = owner;
  await page.goto("/settings/accounts");
  const cards = page.locator('[data-slot="card"]').filter({ has: page.getByRole("heading", { level: 3 }) });
  await expect(cards).toHaveCount(f.expected.size);
  await f.route(page, "**/api/accounts/management", (route) => route.abort("failed"));
  try {
    const failed = page.waitForEvent("requestfailed", { predicate: (request) => request.method() === "GET" && new URL(request.url()).pathname === "/api/accounts/management" });
    await page.getByRole("button", { name: "ตรวจรายการล่าสุด", exact: true }).click(); await failed;
    await expect(page.getByText("โหลดบัญชีและยอดล่าสุดไม่ได้ กรุณาตรวจรายการล่าสุดอีกครั้ง", { exact: true })).toBeVisible();
    await expect(cards).toHaveCount(0); await expect(page.getByText(/^ยอดคงเหลือ:/)).toHaveCount(0);
  } finally { await page.unroute("**/api/accounts/management"); }
  const retrying = responseFor(page, "GET", "/api/accounts/management"); await page.getByRole("button", { name: "ตรวจรายการล่าสุด", exact: true }).click();
  const response = await retrying; expect(response.status()).toBe(200); const latest: unknown = await response.json(); ensure(isManagedAccounts(latest), "Accounts successful retry boundary");
  assertLiteralAccounts([...f.expected.values()], latest.accounts); await expect(cards).toHaveCount(f.expected.size);
  await expect(page.getByText("โหลดบัญชีและยอดล่าสุดไม่ได้ กรุณาตรวจรายการล่าสุดอีกครั้ง", { exact: true })).toHaveCount(0);
  for (const account of latest.accounts) {
    const card = cards.filter({ has: page.getByRole("heading", { name: account.name, exact: true }) });
    await expect(card.getByText(`ยอดคงเหลือ: ${baht(expectedAccount(f, account.id).balanceMinor)}`, { exact: true })).toBeVisible();
  }
  f.record("R8.accounts-current-failure-retry", { failedCurrentReadHidesAllCardsAndBalances: true, actualRetryStatus: 200, readyLiteralsRestored: true }, "controlled-network");
}

export async function runRecoverySelectorReadJourneys(browser: Browser, info: TestInfo) {
  await withLifecycleFixture(browser, info, async ({ owner, peer, step }) => {
    await owner.fixture.account(owner.page, "recovery initial unused", "0", true);
    const remote = await peer();
    await lastActivePairs(owner, remote, step);
    await lostLifecycle(owner, step);
    await step("R7 retained no-op Reconcile replays original receipt after Archive", () => retainedNoop(owner, remote));
    await staleSelectors(owner, remote, step);
    await step("R8 literal mixed corpus at actual admitted Dashboard AsOf", () => mixedAsOf(owner));
    await step("R8 failed current Accounts read hides old balances and explicit retry restores ready", () => accountsReadFailure(owner));
  });
}
