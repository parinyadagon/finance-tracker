import { expect, type Page, type TestInfo } from "@playwright/test";
import type { TransactionPageResponse } from "@/lib/api/generated/ledger";
import { chooseDateRange, chooseOption } from "./controls";
import { postExpense, readExpenseState } from "./expense-validation-fixture";

// Reuse the Auth scenario's existing identity; do not add Sign Up attempts.
export async function verifyTransactionList(page: Page, info: TestInfo) {
  const marker = `FT12B-${crypto.randomUUID()}`;
  const before = await readExpenseState(page);
  const accountId = before.accounts[0].id;
  const categoryId = before.categories[0].id;
  const instant = new Date().toISOString();
  const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Bangkok", calendar: "gregory", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(instant));
  for (const index of [1, 2, 3]) {
    expect((await postExpense(page, { sourceAccountId: accountId, categoryId, amountMinor: String(index * 100), note: `${marker}-${index}`, occurredAt: instant }, `list-${crypto.randomUUID()}`)).status).toBe(201);
  }
  const saved = await readExpenseState(page);
  const params = new URLSearchParams({ search: marker, from: today, to: today, type: "expense", accountId, categoryId, sort: "amount-asc", pageSize: "1" });
  params.sort();
  await page.goto(`/transactions?${params}`);
  const region = page.getByRole("region", { name: "ผลการค้นหา", exact: true });
  const rows = region.getByRole("listitem");
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText(`${marker}-1`);
  await expect(page.getByLabel("ค้นหาในหมายเหตุ")).toHaveValue(marker);
  const firstURL = page.url();
  await page.getByRole("button", { name: "หน้าถัดไป", exact: true }).focus();
  await page.keyboard.press("Enter");
  await expect(rows.first()).toContainText(`${marker}-2`);
  await expect(page.getByRole("heading", { name: "ผลการค้นหา", exact: true })).toBeFocused();
  expect(new URL(page.url()).searchParams.get("page")).toBe("2");
  const secondURL = page.url();
  await page.reload();
  await expect(rows.first()).toContainText(`${marker}-2`);
  await page.goBack();
  await expect(page).toHaveURL(firstURL);
  await expect(rows.first()).toContainText(`${marker}-1`);
  await page.goForward();
  await expect(page).toHaveURL(secondURL);
  await expect(rows.first()).toContainText(`${marker}-2`);
  // The date controls share the existing civil-date Calendar and its keyboard behavior.
  await chooseDateRange(page, page.getByLabel("ช่วงวันที่", { exact: true }), { from: today, to: today });
  await chooseOption(page, page.getByLabel("เรียงลำดับ", { exact: true }), "amount-desc");
  await page.getByRole("button", { name: "ค้นหาและกรอง", exact: true }).click();
  await expect(rows.first()).toContainText(`${marker}-3`);
  expect(new URL(page.url()).searchParams.get("page")).toBeNull();
  const apiPage = await page.evaluate(async query => {
    const response = await fetch(`/api/transactions${query}`, { cache: "no-store" });
    if (!response.ok) throw new Error(`List read failed: ${response.status}`);
    return response.json() as Promise<TransactionPageResponse>;
  }, new URL(page.url()).search);
  expect(apiPage.total).toBe("3");
  expect(apiPage.items[0].note).toBe(`${marker}-3`);

  let failNext = true;
  const pattern = "**/api/transactions?*";
  await page.route(pattern, async route => {
    if (!failNext) { await route.continue(); return; }
    failNext = false;
    await route.fulfill({ status: 503, contentType: "application/json", headers: { "X-Request-ID": "list-browser-failure" }, body: JSON.stringify({ code: "INTERNAL_ERROR", message: "private database detail", fieldErrors: {}, requestId: "list-browser-failure" }) });
  });
  try {
    await page.getByRole("button", { name: "หน้าถัดไป", exact: true }).click();
    await expect(page.getByRole("alert").filter({ hasText: "โหลดรายการไม่ได้" })).toContainText("Request ID: list-browser-failure");
    await expect(page.getByText("private database detail")).toHaveCount(0);
    await expect(rows).toHaveCount(0);
    const failedURL = page.url();
    await page.getByRole("button", { name: "ลองอีกครั้ง", exact: true }).click();
    await expect(rows.first()).toContainText(`${marker}-2`);
    expect(page.url()).toBe(failedURL);
  } finally { await page.unroute(pattern); }

  const originalViewport = page.viewportSize();
  const originalTheme = await page.locator("html").getAttribute("data-theme");
  try {
    for (const viewport of [{ width: 320, height: 568 }, { width: 390, height: 844 }, { width: 768, height: 1024 }, { width: 1024, height: 768 }, { width: 1440, height: 900 }]) {
      await page.setViewportSize(viewport);
      for (const theme of ["light", "dark"] as const) {
        await page.getByRole("button", { name: theme === "light" ? "ใช้ธีมสว่าง" : "ใช้ธีมมืด", exact: true }).click();
        await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
        await expect(rows.first()).toContainText(`${marker}-2`);
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(viewport.width);
        const search = page.getByLabel("ค้นหาในหมายเหตุ", { exact: true });
        await search.focus();
        const style = await search.evaluate(element => { const css = getComputedStyle(element); return { outlineWidth: parseFloat(css.outlineWidth), outlineStyle: css.outlineStyle }; });
        expect(style.outlineWidth).toBeGreaterThanOrEqual(2);
        expect(style.outlineStyle).toBe("solid");
        const range = page.getByLabel("ช่วงวันที่", { exact: true });
        await range.click();
        const calendar = page.getByRole("dialog", { name: "เลือกช่วงวันที่", exact: true });
        const grids = calendar.getByRole("grid");
        await expect(grids).toHaveCount(viewport.width < 768 ? 1 : 2);
        // The enter animation scales the popup; assert its settled geometry.
        for (const grid of await grids.all()) {
          await expect.poll(async () => ((await grid.boundingBox())?.width ?? 0) / 7)
            .toBeGreaterThanOrEqual(viewport.width < 768 ? 44 : 36);
        }
        const box = (await calendar.boundingBox())!;
        expect(box.x).toBeGreaterThanOrEqual(0); expect(box.x + box.width).toBeLessThanOrEqual(viewport.width);
        await page.screenshot({ path: info.outputPath(`ft12b-range-${theme}-${viewport.width}x${viewport.height}.png`) });
        await page.keyboard.press("Escape"); await expect(range).toBeFocused();
        if (viewport.width < 768) {
          expect((await search.boundingBox())!.height).toBeGreaterThanOrEqual(44);
          await page.getByRole("button", { name: "หน้าถัดไป", exact: true }).scrollIntoViewIfNeeded();
          const button = (await page.getByRole("button", { name: "หน้าถัดไป", exact: true }).boundingBox())!;
          const dock = (await page.getByRole("navigation", { name: "เมนูหลัก", exact: true }).boundingBox())!;
          expect(button.y + button.height).toBeLessThanOrEqual(dock.y);
        }
        await page.getByRole("main").screenshot({ path: info.outputPath(`ft12b-${theme}-${viewport.width}x${viewport.height}.png`) });
      }
    }
  } finally {
    if (originalViewport) await page.setViewportSize(originalViewport);
    await page.getByRole("button", { name: originalTheme === "dark" ? "ใช้ธีมมืด" : originalTheme === "system" ? "ใช้ธีมตามระบบ" : "ใช้ธีมสว่าง", exact: true }).click();
  }
  await page.getByLabel("ค้นหาในหมายเหตุ").fill(`${marker}-ไม่พบ`);
  await page.getByLabel("ค้นหาในหมายเหตุ").press("Enter");
  await expect(page.getByText("ไม่พบรายการที่ตรงกับตัวกรอง", { exact: true })).toBeVisible();
  expect(new URL(page.url()).searchParams.get("page")).toBeNull();
  // Every UI operation above is a read; persisted ledger state must stay unchanged.
  expect(await readExpenseState(page)).toEqual(saved);
  await page.goto(`/transactions?${params}&page=99`);
  await expect(page.getByText("หน้านี้ไม่มีรายการ", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "กลับหน้าแรก", exact: true }).click();
  await expect(rows.first()).toContainText(`${marker}-1`);
}
