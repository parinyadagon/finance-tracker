import { randomUUID } from "node:crypto";
import { expect, test, type Page, type TestInfo } from "@playwright/test";
import type { CurrentSessionResponse } from "@/lib/api/generated/auth";
import type { AccountSummaryResponse, TransactionDetailResponse, TransactionPageResponse, TransactionSummaryResponse, UpdateTransactionRequest } from "@/lib/api/generated/ledger";
import { toBangkokInput } from "@/features/transactions/model/transaction-form-values";
import { formatMinorBaht } from "@/features/accounts/adapters";
import { readAccounts } from "./account-validation-fixture";
import { chooseDate, chooseOption, chooseTime } from "./controls";
import { resolveAPIRequestTarget } from "./request-target";
import { FT13FixtureScope, openFT13Database } from "./transaction-edit-database-fixture";

async function read<T>(page: Page, path: string): Promise<T> {
  return page.evaluate(async path => {
    const response = await fetch(path, { cache: "no-store" });
    if (!response.ok) throw new Error(`Fixture read failed: ${response.status}`);
    return response.json();
  }, path);
}
type CSRFTokenResponse = { token: string };

async function request(page: Page, path: string, method: "GET" | "POST" | "PATCH", body?: unknown) {
  return page.evaluate(async ({ path, method, body }) => {
    const csrf = method === "GET" ? undefined : await (await fetch("/api/auth/csrf", { cache: "no-store" })).json() as CSRFTokenResponse;
    const response = await fetch(path, { method, cache: "no-store", headers: { "Content-Type": "application/json", ...(csrf ? { "X-CSRF-Token": csrf.token } : {}), ...(path.match(/\/transactions\/(income|expense)$/) ? { "Idempotency-Key": `ft13c-${crypto.randomUUID()}` } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
    return { status: response.status, payload: await response.json() };
  }, { path, method, body });
}
function command(row: TransactionDetailResponse): UpdateTransactionRequest {
  return { type: row.type, ...(row.type === "income" ? { destinationAccountId: row.destinationAccountId! } : { sourceAccountId: row.sourceAccountId! }), categoryId: row.categoryId!, amountMinor: row.amountMinor, occurredAt: row.occurredAt, ...(row.note ? { note: row.note } : {}), version: row.version };
}
function listURL(values: Record<string, string>) { const query = new URLSearchParams(values); query.sort(); return `/transactions?${query}`; }
const amount = (page: Page) => page.getByLabel("จำนวนเงิน (บาท)", { exact: true });
const save = (page: Page) => page.getByRole("button", { name: "บันทึกการแก้ไข", exact: true });

type CreatedAccount = { owner: string; account: string };

type TransactionEditReply = { device: Page; status: number; payload: unknown };

export async function verifyTransactionEditFullStack(page: Page, peer: Page, foreignPage: Page, info: TestInfo) {
  const db = openFT13Database(new URL(page.url()).origin);
  const [ownSession, foreignSession] = await Promise.all([read<CurrentSessionResponse>(page, "/api/auth/session"), read<CurrentSessionResponse>(foreignPage, "/api/auth/session")]);
  const owners: [string, string] = [db.resolveOwner((await readAccounts(page))[0].id, ownSession.username), db.resolveOwner((await readAccounts(foreignPage))[0].id, foreignSession.username)];
  const original = db.snapshot(owners), marker = `FT13C-${randomUUID()}`;
  const created: CreatedAccount[] = [];
  let scope: FT13FixtureScope | undefined;
  const evidence: unknown[] = [];
  try {
    for (const [index, openingBalanceMinor] of ["100000", "50000", "30000", "10000", "70000"].entries()) {
      const result = await request(index === 4 ? foreignPage : page, "/api/accounts", "POST", { name: `${marker} account ${index}`, type: "cash", openingBalanceMinor, trackingStartDate: "2026-09-01" });
      expect(result.status).toBe(201);
      created.push({ owner: owners[index === 4 ? 1 : 0], account: (result.payload as AccountSummaryResponse).id });
    }
    scope = new FT13FixtureScope(db, owners, created.map(entry => entry.account) as [string, string, string, string, string], marker);
    scope.seedCategories();
    const fixture = scope;
    const detail = (device: Page, id: string) => read<TransactionDetailResponse>(device, `/api/transactions/${id}`);
    async function create(kind: "income" | "expense", account: number, category: number, minor: string, suffix: string, device = page) {
      const result = await request(device, `/api/transactions/${kind}`, "POST", { [kind === "income" ? "destinationAccountId" : "sourceAccountId"]: fixture.accounts[account], categoryId: fixture.categories[category], amountMinor: minor, occurredAt: "2026-09-28T03:00:00.000Z", note: `${marker} ${suffix}` });
      expect(result.status).toBe(201);
      return result.payload as TransactionDetailResponse;
    }
    const main = await create("income", 0, 0, "1000", "main"), archived = await create("income", 2, 2, "100", "archived"), foreign = await create("expense", 4, 4, "100", "private", foreignPage);
    fixture.archive();
    async function balances(expectedB: string, expectedArchived = "30100") {
      const own = await readAccounts(page), other = await readAccounts(foreignPage);
      expect(own.find(item => item.id === fixture.accounts[0])?.balanceMinor).toBe("100000");
      expect(own.find(item => item.id === fixture.accounts[1])?.balanceMinor).toBe(expectedB);
      expect(other.find(item => item.id === fixture.accounts[4])?.balanceMinor).toBe("69900");
      expect(fixture.archivedBalance(fixture.accounts[2])).toBe(expectedArchived);
    }
    const originalURL = listURL({ search: `${marker} main`, from: "2026-09-28", to: "2026-09-28", type: "income", page: "1", pageSize: "20" });
    await test.step("edits every field, changes month/type/account and verifies hand-calculated balances", async () => {
      expect((await readAccounts(page)).find(item => item.id === fixture.accounts[0])?.balanceMinor).toBe("101000");
      await page.goto(originalURL); await page.getByRole("link", { name: /แก้ไขรายการ/ }).click();
      await expect(amount(page)).toHaveValue("10.00"); await expect(page.getByText("Version 1", { exact: true })).toBeVisible();
      await page.getByRole("button", { name: "รายจ่าย", exact: true }).click();
      await chooseOption(page, page.getByLabel("บัญชีต้นทาง", { exact: true }), fixture.accounts[1]);
      await chooseOption(page, page.getByLabel("หมวดรายจ่าย", { exact: true }), fixture.categories[1]);
      await amount(page).fill("3.00");
      await chooseDate(page, page.getByLabel("วันที่ (Asia/Bangkok)", { exact: true }), "2026-10-01");
      await chooseTime(page, page.getByLabel("เวลา (Asia/Bangkok)", { exact: true }), "00:00:00");
      await page.getByLabel("หมายเหตุ (ไม่บังคับ)", { exact: true }).fill(`${marker} main edited`);
      await save(page).click(); await expect(page).toHaveURL(new URL(originalURL, page.url()).href);
      await expect(page.getByText("ไม่พบรายการที่ตรงกับตัวกรอง", { exact: true })).toBeVisible();
      expect(await detail(page, main.id)).toMatchObject({ id: main.id, version: 2, type: "expense", amountMinor: "300", sourceAccountId: fixture.accounts[1], destinationAccountId: null, categoryId: fixture.categories[1], occurredAt: "2026-09-30T17:00:00Z", note: `${marker} main edited` });
      await balances("49700");
      const october = listURL({ search: `${marker} main`, from: "2026-10-01", to: "2026-10-31", type: "expense" });
      const octoberRows = await read<TransactionPageResponse>(page, october.replace("/transactions", "/api/transactions"));
      expect(octoberRows.items.map(item => item.id)).toEqual([main.id]);
      await page.goto(october); await page.getByRole("link", { name: /แก้ไขรายการ/ }).click();
      await page.getByRole("button", { name: "รายรับ", exact: true }).click();
      await chooseOption(page, page.getByLabel("หมวดรายรับ", { exact: true }), fixture.categories[0]);
      await amount(page).fill("12.50");
      const now = toBangkokInput(new Date());
      await chooseDate(page, page.getByLabel("วันที่ (Asia/Bangkok)", { exact: true }), now.slice(0, 10));
      await chooseTime(page, page.getByLabel("เวลา (Asia/Bangkok)", { exact: true }), now.slice(11));
      await save(page).click(); await expect(page).toHaveURL(new URL(october, page.url()).href);
      expect(await detail(page, main.id)).toMatchObject({ id: main.id, version: 3, type: "income", amountMinor: "1250", destinationAccountId: fixture.accounts[1], sourceAccountId: null, categoryId: fixture.categories[0] });
      await balances("51250");
      evidence.push({ step: "Income A10 → Expense B3 → Income B12.50", id: main.id, versions: [1, 2, 3], A: [101000, 100000, 100000], B: [50000, 49700, 51250] });
    });
    const editURL = `/transactions/${main.id}/edit`;
    await test.step("competes in two independent browser contexts and preserves the losing draft", async () => {
      await Promise.all([page.goto(editURL), peer.goto(editURL)]);
      await expect(page.getByText("Version 3", { exact: true })).toBeVisible(); await expect(peer.getByText("Version 3", { exact: true })).toBeVisible();
      await amount(page).fill("15.00"); await amount(peer).fill("17.00");
      const replies: TransactionEditReply[] = [];
      const response = (device: Page) => device.waitForResponse(reply => reply.url().endsWith(`/api/transactions/${main.id}`) && reply.request().method() === "PATCH").then(async reply => { replies.push({ device, status: reply.status(), payload: await reply.json() }); });
      await Promise.all([response(page), response(peer), save(page).click(), save(peer).click()]);
      expect(replies.map(item => item.status).sort()).toEqual([200, 409]);
      const latest = await detail(page, main.id); expect(latest.version).toBe(4);
      const loser = replies.find(item => item.status === 409)!;
      expect(loser.payload).toMatchObject({ code: "RESOURCE_CONFLICT", currentVersion: 4, currentTransaction: { id: main.id, version: 4, amountMinor: latest.amountMinor } });
      const draft = loser.device === page ? "15.00" : "17.00";
      await expect(amount(loser.device)).toHaveValue(draft); await expect(save(loser.device)).toBeDisabled();
      await loser.device.getByRole("button", { name: "ใช้ข้อมูลล่าสุดในฟอร์ม", exact: true }).click();
      await loser.device.getByRole("button", { name: "เก็บค่าที่กรอก", exact: true }).click(); await expect(amount(loser.device)).toHaveValue(draft);
      await loser.device.getByRole("button", { name: "ใช้ข้อมูลล่าสุดในฟอร์ม", exact: true }).click();
      await loser.device.getByRole("button", { name: "ยืนยันแทนค่าฟอร์ม", exact: true }).click();
      await expect(loser.device.getByText("Version 4", { exact: true })).toBeVisible();
      expect(await detail(page, main.id)).toEqual(latest);
      await balances(String(50000 + Number(latest.amountMinor)));
      evidence.push({ step: "two contexts", version: latest.version, winnerAmountMinor: latest.amountMinor, replies: replies.map(item => item.status) });
    });
    await test.step("rejects both directions of foreign access and invalid/new-archived references without ledger writes", async () => {
      const before = fixture.snapshot(), latest = await detail(page, main.id), foreignLatest = await detail(foreignPage, foreign.id);
      for (const [device, privateRow] of [[page, foreignLatest], [foreignPage, latest]] as const) {
        for (const method of ["GET", "PATCH"] as const) {
          const result = await request(device, `/api/transactions/${privateRow.id}`, method, method === "PATCH" ? command(privateRow) : undefined);
          expect(result.status).toBe(404); expect(result.payload).not.toHaveProperty("currentTransaction");
          expect(JSON.stringify(result.payload)).not.toContain(privateRow.note);
        }
      }
      const valid = command(latest);
      for (const invalid of [
        { amountMinor: "0" }, { amountMinor: "100000000000000" }, { amountMinor: "1.5" }, { occurredAt: "invalid" },
        { occurredAt: "2026-08-31T00:00:00Z" }, { occurredAt: new Date(Date.now() + 600_000).toISOString() },
        { categoryId: fixture.categories[1] }, { destinationAccountId: fixture.accounts[3] }, { categoryId: fixture.categories[3] },
        { destinationAccountId: fixture.accounts[4] }, { categoryId: fixture.categories[4] },
      ]) {
        const result = await request(page, `/api/transactions/${main.id}`, "PATCH", { ...valid, ...invalid });
        expect(result.status).toBe(422); expect(result.payload.code).toBe("VALIDATION_ERROR");
        expect(result.payload).not.toHaveProperty("currentTransaction"); expect(fixture.snapshot()).toBe(before);
      }
      const foreignInvalid = await request(foreignPage, `/api/transactions/${foreign.id}`, "PATCH", { ...command(foreignLatest), sourceAccountId: fixture.accounts[0], categoryId: fixture.categories[1] });
      expect(foreignInvalid.status).toBe(422); expect(fixture.snapshot()).toBe(before);
      await foreignPage.goto(editURL); await expect(amount(foreignPage)).toHaveCount(0);
      await expect(foreignPage.getByRole("alert").filter({ hasText: "ตรวจข้อมูลการแก้ไข" })).toBeVisible(); await expect(foreignPage.getByText(`${marker} main edited`, { exact: true })).toHaveCount(0);
      await page.goto(editURL);
      await page.getByLabel("บัญชีปลายทาง", { exact: true }).click();
      for (const index of [2, 3, 4]) await expect(page.locator(`[role="option"][data-value="${fixture.accounts[index]}"]`)).toHaveCount(0);
      await page.keyboard.press("Escape");
      await page.getByLabel("หมวดรายรับ", { exact: true }).click();
      for (const index of [2, 3, 4]) await expect(page.locator(`[role="option"][data-value="${fixture.categories[index]}"]`)).toHaveCount(0);
      await page.keyboard.press("Escape"); expect(fixture.snapshot()).toBe(before);
    });
    await test.step("retains original archived references then removes the old account effect when moving", async () => {
      await page.goto(`/transactions/${archived.id}/edit`);
      await expect(page.getByLabel("บัญชีปลายทาง", { exact: true })).toContainText("เก็บถาวร");
      await expect(page.getByLabel("หมวดรายรับ", { exact: true })).toContainText("เก็บถาวร");
      // SSR fields can be visible before RHF has registered. A read-only popup
      // interaction confirms browser readiness without sending an unchanged edit.
      await expect(async () => {
        if (!await page.getByRole("listbox").isVisible()) await page.getByLabel("บัญชีปลายทาง", { exact: true }).click();
        await expect(page.getByRole("listbox")).toBeVisible({ timeout: 1000 });
      }).toPass({ timeout: 10_000 });
      await page.keyboard.press("Escape");
      await amount(page).fill("2.00"); await expect(amount(page)).toHaveValue("2.00");
      await save(page).click(); await expect(page).toHaveURL(/\/transactions$/);
      expect(await detail(page, archived.id)).toMatchObject({ id: archived.id, version: 2, amountMinor: "200", destinationAccountId: fixture.accounts[2], categoryId: fixture.categories[2], destinationAccountArchived: true, categoryArchived: true });
      expect(fixture.archivedBalance(fixture.accounts[2])).toBe("30200");
      await page.goto(`/transactions/${archived.id}/edit`);
      await chooseOption(page, page.getByLabel("บัญชีปลายทาง", { exact: true }), fixture.accounts[1]);
      await save(page).click(); await expect(page).toHaveURL(/\/transactions$/);
      expect(await detail(page, archived.id)).toMatchObject({ version: 3, destinationAccountId: fixture.accounts[1], categoryId: fixture.categories[2], categoryArchived: true });
      const latest = await detail(page, main.id); await balances(String(50200 + Number(latest.amountMinor)), "30000");
    });
    await test.step("recovers a real committed PATCH with a lost response and failed status read before returning without a second PATCH", async () => {
      await page.goto(editURL);
      const before = await detail(page, main.id), pattern = `**/api/transactions/${main.id}`, target = resolveAPIRequestTarget(new URL(page.url()).origin);
      let mutations = 0, failRead = true;
      await page.route(pattern, async route => {
        if (route.request().method() === "PATCH") {
          mutations++;
          const reply = await route.fetch({ url: `${target.baseURL}/api/transactions/${main.id}`, headers: { ...route.request().headers(), Host: target.host } });
          expect(reply.status()).toBe(200); await route.abort("failed");
        } else if (failRead) {
          failRead = false;
          await route.fulfill({ status: 503, contentType: "application/json", headers: { "X-Request-ID": "ft13c-read-failed" }, body: JSON.stringify({ code: "INTERNAL_ERROR", message: "private internal failure", requestId: "ft13c-read-failed", fieldErrors: {} }) });
        } else await route.continue();
      });
      try {
        await amount(page).fill("25.25"); await save(page).click();
        await expect(page.getByText(/ยังยืนยันผลการบันทึกไม่ได้/)).toBeVisible(); await expect(amount(page)).toHaveValue("25.25"); await expect(save(page)).toBeDisabled();
        await page.getByRole("button", { name: "ตรวจผล / โหลดข้อมูลล่าสุด", exact: true }).click();
        await expect(page.getByText("ft13c-read-failed", { exact: false })).toBeVisible();
        await expect(page.getByText("private internal failure", { exact: true })).toHaveCount(0); await expect(amount(page)).toHaveValue("25.25"); await expect(save(page)).toBeDisabled();
        await page.getByRole("button", { name: "ตรวจผล / โหลดข้อมูลล่าสุด", exact: true }).click();
        await page.getByRole("button", { name: "ใช้ผลล่าสุดและกลับรายการ", exact: true }).click(); await expect(page).toHaveURL(/\/transactions$/);
        expect(mutations).toBe(1); expect(await detail(page, main.id)).toMatchObject({ version: before.version + 1, amountMinor: "2525" });
        await balances("52725", "30000"); evidence.push({ step: "lost response/read failure", mutations, version: before.version + 1, A: "100000", B: "52725", archivedA: "30000", foreignA: "69900" });
      } finally { await page.unroute(pattern); }
    });
    await test.step("matches reloaded list, recent, Accounts and Dashboard against the same ledger", async () => {
      const final = await detail(page, main.id);
      await page.goto(listURL({ search: `${marker} main` })); await page.reload();
      const rows = await read<TransactionPageResponse>(page, `/api/transactions?search=${marker}`);
      expect(rows.items.find(item => item.id === main.id)).toMatchObject({ amountMinor: "2525", type: "income" });
      await expect(page.getByRole("listitem").filter({ hasText: `${marker} main edited` })).toContainText("฿25.25");
      const recent = await read<TransactionSummaryResponse[]>(page, "/api/transactions/recent"); expect(recent.find(item => item.id === main.id)).toMatchObject({ amountMinor: final.amountMinor });
      await page.goto("/transactions/new"); await expect(page.getByRole("listitem").filter({ hasText: `${marker} main edited` })).toContainText("฿25.25");
      await page.goto("/"); await page.reload();
      const accountRows = page.getByRole("list", { name: "บัญชีที่ใช้งาน", exact: true }).getByRole("listitem");
      for (const [index, minor] of [[0, "100000"], [1, "52725"]] as const) await expect(accountRows.filter({ hasText: `${marker} account ${index}` })).toContainText(formatMinorBaht(minor));
      await page.goto("/settings/accounts");
      const card = page.locator('[data-slot="card"]').filter({ has: page.getByRole("heading", { name: `${marker} account 1`, exact: true }) });
      await expect(card).toContainText("฿527.25"); await balances("52725", "30000");
    });
    await info.attach("ft13c-manual-ledger", { body: JSON.stringify({ browser: page.context().browser()?.version(), viewport: page.viewportSize(), evidence }, null, 2), contentType: "application/json" });
  } finally {
    if (scope) scope.cleanup(); else db.cleanupAccounts(created);
    expect(db.snapshot(owners), "Both owners' ledger snapshots must equal their state before this fixture").toBe(original);
  }
}
