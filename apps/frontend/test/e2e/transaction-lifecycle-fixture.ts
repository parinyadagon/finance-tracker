import { randomUUID } from "node:crypto";
import { expect, type Page, type TestInfo } from "@playwright/test";
import type { AccountSummaryResponse, IncomeCategoryResponse, TransactionDetailResponse, DeleteTransactionResponse } from "@/lib/api/generated/ledger";
import { openFT14Database } from "./transaction-lifecycle-database-fixture";
import { resolveAPIRequestTarget } from "./request-target";

async function read<T>(page: Page, path: string): Promise<T> {
  return page.evaluate(async (path) => { const response = await fetch(path, { cache: "no-store" }); if (!response.ok) throw new Error(`Fixture read failed: ${response.status}`); return response.json(); }, path);
}
async function restoredVersion(page: Page, id: string): Promise<number | null> {
  return page.evaluate(async (id) => {
    const response = await fetch(`/api/transactions/${id}`, { cache: "no-store" });
    if (response.status === 404) return null; // Undo may still be committing.
    if (!response.ok) throw new Error(`Fixture read failed: ${response.status}`);
    return (await response.json()).version;
  }, id);
}
async function mutate(page: Page, path: string, method: string, body: unknown, key?: string) {
  return page.evaluate(async ({ path, method, body, key }) => {
    const { token } = await (await fetch("/api/auth/csrf", { cache: "no-store" })).json();
    const response = await fetch(path, { method, headers: { "Content-Type": "application/json", "X-CSRF-Token": token, ...(key ? { "Idempotency-Key": key } : {}) }, body: JSON.stringify(body) });
    return { status: response.status, body: await response.json() };
  }, { path, method, body, key });
}
type LifecycleSession = { username: string };

type TransactionNote = { note: string };

export async function verifyTransactionLifecycle(page: Page, foreignPage: Page, info: TestInfo) {
  const origin = new URL(page.url()).origin;
  const db = openFT14Database(origin);
  const accounts = await read<AccountSummaryResponse[]>(page, "/api/accounts");
  const categories = await read<IncomeCategoryResponse[]>(page, "/api/categories/income");
  const session = await read<LifecycleSession>(page, "/api/auth/session");
  const account = accounts[0], category = categories[0];
  const owner = db.resolveOwner(account.id, session.username);
  const marker = `FT14-${randomUUID()}`, ids: string[] = [];
  let counter = 0;
  const sql = (value: string) => `'${value.replaceAll("'", "''")}'`;
  async function create() {
    const note = `${marker}-${counter++}`;
    const created = await mutate(page, "/api/transactions/income", "POST", { destinationAccountId: account.id, categoryId: category.id, amountMinor: "12345", occurredAt: new Date().toISOString(), note }, `${marker}-${randomUUID()}`);
    expect(created.status).toBe(201); ids.push(created.body.id);
    return { id: created.body.id as string, note };
  }
  async function openRow(item: TransactionNote) {
    await page.goto(`/transactions?search=${encodeURIComponent(item.note)}`);
    const row = page.locator('section[aria-labelledby="txn-results-title"]').getByRole("listitem").filter({ hasText: item.note });
    await expect(row).toHaveCount(1);
    return row;
  }
  async function clickDelete(item: TransactionNote, clockSkew = 0) {
    const row = await openRow(item);
    await page.evaluate((skew) => { const wallClock = Date.now; Date.now = () => wallClock() + skew; }, clockSkew);
    await row.getByRole("button", { name: /^ลบรายการ/ }).click();
    await expect(page.getByRole("alertdialog")).toContainText("฿123.45");
    await page.getByRole("button", { name: "ยืนยันลบ", exact: true }).click();
    return row;
  }
  try {
    for (const theme of ["light", "dark"] as const) {
      await page.context().addCookies([{ name: "finance_theme", value: theme, url: origin }]);
      for (const viewport of [{ width: 320, height: 568 }, { width: 390, height: 844 }, { width: 768, height: 1024 }, { width: 1440, height: 900 }]) {
        await page.setViewportSize(viewport);
        const item = await create(), before = (await read<AccountSummaryResponse[]>(page, "/api/accounts")).find((a) => a.id === account.id)!;
        const row = await clickDelete(item, theme === "light" ? 15000 : -15000);
        await expect(row).toHaveCount(0);
        const undo = page.locator(`button[aria-describedby="undo-summary-${item.id}"]`); await expect(undo).toBeVisible();
        await expect(page.getByRole("alertdialog")).toHaveCount(0);
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(viewport.width);
        if (viewport.width < 768) {

          await expect.poll(async () => {
            const box = (await undo.boundingBox())!, dock = (await page.getByRole("navigation", { name: "เมนูหลัก", exact: true }).boundingBox())!;
            return box.y + box.height - dock.y;
          }).toBeLessThanOrEqual(0);
          expect((await undo.boundingBox())!.height).toBeGreaterThanOrEqual(44);
        }
        expect(BigInt((await read<AccountSummaryResponse[]>(page, "/api/accounts")).find((a) => a.id === account.id)!.balanceMinor)).toBe(BigInt(before.balanceMinor) - BigInt(12345));
        await page.screenshot({ path: info.outputPath(`ft14-undo-${theme}-${viewport.width}.png`) });
        await undo.focus(); await page.keyboard.press("Enter");
        await expect(row).toHaveCount(1);
        expect((await read<TransactionDetailResponse>(page, `/api/transactions/${item.id}`)).version).toBe(3);
        expect((await read<AccountSummaryResponse[]>(page, "/api/accounts")).find((a) => a.id === account.id)!.balanceMinor).toBe(before.balanceMinor);
      }
    }
    await page.setViewportSize({ width: 1440, height: 900 });
    // Delete uses the saved snapshot while Cancel preserves an unsaved edit draft.
    const edited = await create();
    await page.goto(`/transactions/${edited.id}/edit`);
    const amount = page.getByLabel("จำนวนเงิน (บาท)", { exact: true });
    await expect(amount).toHaveValue("123.45");
    await amount.fill("999.99");
    await expect(amount).toHaveValue("999.99");
    await page.getByRole("button", { name: "ลบรายการที่บันทึกอยู่", exact: true }).click();
    await expect(page.getByRole("alertdialog")).toContainText("฿123.45");
    await page.getByRole("button", { name: "ยกเลิก", exact: true }).click();
    await expect(amount).toHaveValue("999.99");
    await page.getByRole("button", { name: "ลบรายการที่บันทึกอยู่", exact: true }).click();
    await page.getByRole("button", { name: "ยืนยันลบ", exact: true }).click();
    await expect(page).toHaveURL(/\/transactions$/);
    await page.locator(`button[aria-describedby="undo-summary-${edited.id}"]`).click();
    await expect.poll(() => restoredVersion(page, edited.id)).toBe(3);
    // Client navigation preserves the provider and its capability; no reload.
    const navigated = await create(); await clickDelete(navigated);
    await page.getByRole("link", { name: "เพิ่มรายการ", exact: true }).first().click();
    await expect(page).toHaveURL(/\/transactions\/new/); await page.locator(`button[aria-describedby="undo-summary-${navigated.id}"]`).click();
    await expect.poll(() => restoredVersion(page, navigated.id)).toBe(3);
    // A stale confirmation requires a fresh read and another human confirmation.
    const conflict = await create(), conflictRow = await openRow(conflict);
    await conflictRow.getByRole("button", { name: /^ลบรายการ/ }).click();
    const latest = await read<TransactionDetailResponse>(page, `/api/transactions/${conflict.id}`);
    expect((await mutate(page, `/api/transactions/${conflict.id}`, "PATCH", { type: "income", destinationAccountId: account.id, categoryId: category.id, amountMinor: "12345", occurredAt: latest.occurredAt, note: latest.note, version: 1 })).status).toBe(200);
    await page.getByRole("button", { name: "ยืนยันลบ", exact: true }).click();
    await expect(page.getByText(/ข้อมูลถูกแก้จากอุปกรณ์อื่น โหลดรายการล่าสุด/)).toBeVisible();
    await page.getByRole("button", { name: "โหลดข้อมูลล่าสุด", exact: true }).click();
    await page.getByRole("button", { name: "ยืนยันลบ", exact: true }).click();
    await page.locator(`button[aria-describedby="undo-summary-${conflict.id}"]`).click();
    await expect.poll(() => restoredVersion(page, conflict.id)).toBe(4);
    // Lose a response only after the real server has committed; do not replay Delete.
    const lost = await create(); let deletes = 0;
    const pattern = `**/api/transactions/${lost.id}`, target = resolveAPIRequestTarget(origin);
    await page.route(pattern, async (route) => {
      if (route.request().method() !== "DELETE") { await route.continue(); return; }
      deletes++;
      const response = await route.fetch({ url: `${target.baseURL}/api/transactions/${lost.id}`, headers: { ...route.request().headers(), Host: target.host } });
      expect(response.status()).toBe(200); await route.abort("failed");
    });
    try {
      await clickDelete(lost);
      await page.getByRole("button", { name: "โหลดข้อมูลล่าสุด", exact: true }).click();
      await expect(page.getByText(/จะกู้ Undo จากคำขอนี้ไม่ได้/)).toBeVisible(); expect(deletes).toBe(1);
      await page.getByRole("button", { name: "กลับรายการล่าสุด", exact: true }).click();
    } finally { await page.unroute(pattern); }
    // Same validated token always yields 410 for another owner and after expiry/purge.
    const expired = await create();
    const deletion = await mutate(page, `/api/transactions/${expired.id}`, "DELETE", { version: 1 }); expect(deletion.status).toBe(200);
    const capability = deletion.body as DeleteTransactionResponse;
    expect(await mutate(foreignPage, "/api/transactions/undo", "POST", { undoToken: capability.undoToken })).toMatchObject({ status: 410, body: { code: "UNDO_EXPIRED" } });
    await expect.poll(() => Date.now(), { timeout: 12000, intervals: [250] }).toBeGreaterThanOrEqual(Date.parse(capability.undoExpiresAt));
    expect(await mutate(page, "/api/transactions/undo", "POST", { undoToken: capability.undoToken })).toMatchObject({ status: 410, body: { code: "UNDO_EXPIRED" } });
    // Observe the real minute worker; no SQL expiry manipulation or direct purge.
    await expect.poll(() => db.query(`SELECT count(*) FROM transactions WHERE user_id=${sql(owner)} AND id=${sql(expired.id)};`), { timeout: 70000, intervals: [1000] }).toBe("0");
    expect(await mutate(page, "/api/transactions/undo", "POST", { undoToken: capability.undoToken })).toMatchObject({ status: 410, body: { code: "UNDO_EXPIRED" } });
  } finally {
    if (ids.some((id) => !/^[0-9a-f-]{36}$/.test(id))) throw new Error("Unexpected fixture ID");
    if (ids.length) db.query(`DELETE FROM transactions WHERE user_id=${sql(owner)} AND id IN (${ids.map(sql).join(",")}) AND left(note,${marker.length})=${sql(marker)};`);
    db.query(`DELETE FROM idempotency_records WHERE user_id=${sql(owner)} AND operation='create_income' AND left(idempotency_key,${marker.length})=${sql(marker)};`);
  }
}
