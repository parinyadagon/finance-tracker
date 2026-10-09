import { expect, type Page, type TestInfo } from "@playwright/test";
import type { TransactionDetailResponse, UpdateTransactionRequest } from "@/lib/api/generated/ledger";
import { postExpense, readExpenseState } from "./expense-validation-fixture";
import { resolveAPIRequestTarget } from "./request-target";

type CSRFTokenResponse = { token: string };

export async function verifyTransactionEdit(page: Page, info: TestInfo) {
  const state = await readExpenseState(page), marker = `FT13B-${crypto.randomUUID()}`;
  const created = await postExpense(page, { sourceAccountId: state.accounts[0].id, categoryId: state.categories[0].id, amountMinor: "100", occurredAt: new Date().toISOString(), note: marker }, `edit-${crypto.randomUUID()}`);
  expect(created.status).toBe(201);
  const id = (created.payload as TransactionDetailResponse).id;
  const params = new URLSearchParams({ search: marker, page: "1", pageSize: "20" });
  params.sort();
  const query = params.toString();
  const listURL = `/transactions?${query}`;
  await page.goto(listURL);
  await page.getByRole("link", { name: /แก้ไขรายการ/ }).click();
  const amount = page.getByLabel("จำนวนเงิน (บาท)", { exact: true });
  await expect(amount).toHaveValue("1.00");
  await expect(page.getByText("Version 1", { exact: true })).toBeVisible();
  const originalViewport = page.viewportSize();
  const theme = await page.locator("html").getAttribute("data-theme");
  try {
    for (const viewport of [{ width: 320, height: 568 }, { width: 390, height: 844 }, { width: 768, height: 1024 }, { width: 1440, height: 900 }]) {
      await page.setViewportSize(viewport);
      for (const mode of ["light", "dark"] as const) {
        await page.getByRole("button", { name: mode === "light" ? "ใช้ธีมสว่าง" : "ใช้ธีมมืด", exact: true }).click();
        await amount.focus();
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(viewport.width);
        const outline = await amount.evaluate(element => parseFloat(getComputedStyle(element).outlineWidth));
        expect(outline).toBeGreaterThanOrEqual(2);
        if (viewport.width < 768) expect((await amount.boundingBox())!.height).toBeGreaterThanOrEqual(44);
        const date = page.getByLabel("วันที่ (Asia/Bangkok)", { exact: true });
        await date.click();
        const calendar = page.locator('[data-slot="popover-content"]').filter({ has: page.getByRole("grid") });
        await expect(calendar).toBeVisible();
        await expect.poll(async () => { const box = await calendar.boundingBox(); return Boolean(box && box.x >= 0 && box.x + box.width <= viewport.width); }).toBe(true);
        await page.keyboard.press("Escape"); await expect(date).toBeFocused();
        if (viewport.width < 768) {
          const save = page.getByRole("button", { name: "บันทึกการแก้ไข", exact: true });
          await save.scrollIntoViewIfNeeded();
          const dock = page.getByRole("navigation", { name: "เมนูหลัก", exact: true });
          expect((await save.boundingBox())!.y + (await save.boundingBox())!.height).toBeLessThanOrEqual((await dock.boundingBox())!.y);
        }
        await page.getByRole("main").screenshot({ path: info.outputPath(`ft13b-edit-${mode}-${viewport.width}x${viewport.height}.png`) });
      }
    }
  } finally {
    if (originalViewport) await page.setViewportSize(originalViewport);
    await page.getByRole("button", { name: theme === "dark" ? "ใช้ธีมมืด" : theme === "system" ? "ใช้ธีมตามระบบ" : "ใช้ธีมสว่าง", exact: true }).click();
  }
  await amount.fill("0");
  await page.getByRole("button", { name: "บันทึกการแก้ไข", exact: true }).focus();
  await page.keyboard.press("Enter");
  await expect(amount).toHaveAttribute("aria-invalid", "true");
  await expect(amount).toBeFocused();
  await amount.fill("100.25");
  await page.getByRole("button", { name: "บันทึกการแก้ไข", exact: true }).click();
  await expect(page).toHaveURL(new URL(listURL, page.url()).href);
  await expect(page.getByRole("listitem").filter({ hasText: marker })).toContainText("฿100.25");
  await page.getByRole("link", { name: /แก้ไขรายการ/ }).click();
  await expect(page.getByText("Version 2", { exact: true })).toBeVisible();
  const readDetail = () => page.evaluate(async id => {
    const response = await fetch(`/api/transactions/${id}`, { cache: "no-store" });
    if (!response.ok) throw new Error(`Detail read failed: ${response.status}`);
    return response.json() as Promise<TransactionDetailResponse>;
  }, id);
  const current = await readDetail();
  const command: UpdateTransactionRequest = { type: "expense", sourceAccountId: current.sourceAccountId!, categoryId: current.categoryId!, amountMinor: "20000", occurredAt: current.occurredAt, note: marker, version: 2 };
  const status = await page.evaluate(async ({ id, command }) => {
    const csrf = await (await fetch("/api/auth/csrf", { cache: "no-store" })).json() as CSRFTokenResponse;
    return (await fetch(`/api/transactions/${id}`, { method: "PATCH", headers: { "Content-Type": "application/json", "X-CSRF-Token": csrf.token }, body: JSON.stringify(command) })).status;
  }, { id, command });
  expect(status).toBe(200);
  await amount.fill("150.25");
  await page.getByRole("button", { name: "บันทึกการแก้ไข", exact: true }).click();
  await expect(page.getByText(/ข้อมูลถูกแก้จากอุปกรณ์อื่น/)).toBeVisible();
  await expect(amount).toHaveValue("150.25");
  await page.getByRole("button", { name: "ใช้ข้อมูลล่าสุดในฟอร์ม", exact: true }).click();
  await expect(page.getByRole("alertdialog")).toBeVisible();
  await page.getByRole("button", { name: "เก็บค่าที่กรอก", exact: true }).click();
  await expect(page.getByRole("alertdialog")).toBeHidden();
  await expect(amount).toHaveValue("150.25");
  await page.getByRole("button", { name: "ใช้ข้อมูลล่าสุดในฟอร์ม", exact: true }).click();
  await page.getByRole("button", { name: "ยืนยันแทนค่าฟอร์ม", exact: true }).click();
  await expect(amount).toHaveValue("200.00");
  await expect(page.getByText("Version 3", { exact: true })).toBeVisible();
  let mutations = 0;
  const pattern = `**/api/transactions/${id}`;
  const target = resolveAPIRequestTarget(new URL(page.url()).origin);
  await page.route(pattern, async route => {
    if (route.request().method() !== "PATCH") { await route.continue(); return; }
    mutations++;
    const response = await route.fetch({ url: `${target.baseURL}/api/transactions/${id}`, headers: { ...route.request().headers(), Host: target.host } });
    expect(response.status()).toBe(200);
    await route.abort("failed");
  });
  try {
    await amount.fill("250.25");
    await page.getByRole("button", { name: "บันทึกการแก้ไข", exact: true }).click();
    await expect(page.getByText(/ยังยืนยันผลการบันทึกไม่ได้/)).toBeVisible();
    await expect(amount).toHaveValue("250.25");
    await expect(page.getByRole("button", { name: "บันทึกการแก้ไข", exact: true })).toBeDisabled();
    await page.getByRole("button", { name: "ตรวจผล / โหลดข้อมูลล่าสุด", exact: true }).click();
    await page.getByRole("button", { name: "ใช้ผลล่าสุดและกลับรายการ", exact: true }).click();
    await expect(page).toHaveURL(new URL(listURL, page.url()).href);
    expect(mutations).toBe(1);
    expect(await readDetail()).toMatchObject({ id, version: 4, amountMinor: "25025" });
    await expect(page.getByRole("listitem").filter({ hasText: marker })).toContainText("฿250.25");
  } finally { await page.unroute(pattern); }
}
