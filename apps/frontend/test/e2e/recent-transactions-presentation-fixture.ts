import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import { resolve } from "node:path";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import react from "@vitejs/plugin-react";
import { expect, type Page, type TestInfo } from "@playwright/test";
import type { TransactionSummaryResponse } from "@/lib/api/generated/ledger";
import { expectRecentHistory } from "./recent-transactions-fixture";

// Controlled presentation data, not evidence of mutations on Preview.
// The real archived joins are covered by the isolated PostgreSQL integration test.
const rows: TransactionSummaryResponse[] = [
  { id: "fixture-income", type: "income", amountMinor: "99999999999999", sourceAccountId: null, sourceAccountName: null, destinationAccountId: "archived-account", destinationAccountName: "A".repeat(80), categoryId: "archived-category", categoryName: "ก".repeat(50), note: "n".repeat(500), occurredAt: "2025-12-31T17:00:00Z", version: 1 },
  { id: "fixture-transfer", type: "transfer", amountMinor: "125075", sourceAccountId: "archived-source", sourceAccountName: "บัญชีเก็บถาวร", destinationAccountId: "archived-destination", destinationAccountName: "บัญชีปลายทางเก็บถาวร", categoryId: null, categoryName: null, note: "หมายเหตุหลายบรรทัด\nข้อความภาษาไทยยาวที่ยังต้องอ่านได้ทั้งหมด", occurredAt: "2026-09-29T03:00:00Z", version: 1 },
  { id: "fixture-adjustment", type: "adjustment", amountMinor: "100", sourceAccountId: null, sourceAccountName: null, destinationAccountId: "archived-destination", destinationAccountName: "บัญชีปลายทางเก็บถาวร", categoryId: null, categoryName: null, note: "ปรับยอดจากการตรวจนับ", occurredAt: "2026-09-29T03:00:00Z", version: 1 },
  { id: "fixture-adjustment-decrease", type: "adjustment", amountMinor: "100", sourceAccountId: "archived-source", sourceAccountName: "บัญชีเก็บถาวร", destinationAccountId: null, destinationAccountName: null, categoryId: null, categoryName: null, note: "ปรับยอดลดจากการตรวจนับ", occurredAt: "2026-09-29T03:00:00Z", version: 1 },
];

export async function verifyRecentTransactionStressPresentation(page: Page, info: TestInfo) {
  const previousURL = page.url();
  const previousViewport = page.viewportSize();
  const styles = await page.evaluate(() => ({
    links: Array.from(document.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]')).map(link => link.href),
    htmlClass: document.documentElement.className, bodyClass: document.body.className,
  }));
  expect(styles.links.length).toBeGreaterThan(0);
  // This URL is intercepted only in this test. No production route or API mock is added.
  const fixtureURL = new URL("/ui06-presentation-fixture", previousURL).href;
  // Playwright's JSX transform produces test descriptors, not React elements.
  // Load the actual component with the existing Vite dependency in middleware mode
  // (no listening server), then render normal React markup for browser layout checks.
  // Resolve Vite through its owning direct dependency instead of depending on
  // package-manager hoisting or loading the entire Vitest runner in Playwright.
  const vitePath = createRequire(require.resolve("vitest/package.json")).resolve("vite");
  const { createServer } = await import(pathToFileURL(vitePath).href) as typeof import("vitest/node")["Vite"];
  const renderer = await createServer({
    configFile: false, plugins: [react()], appType: "custom", server: { middlewareMode: true },
    resolve: { alias: { "@": resolve(process.cwd()) } },
  });
  let markup: string;
  try {
    const { RecentTransactions } = await renderer.ssrLoadModule("/features/transactions/recent/recent-transactions.tsx");
    markup = renderToStaticMarkup(createElement(RecentTransactions, { transactions: rows }));
  } finally { await renderer.close(); }
  const html = `<!doctype html><html lang="th" class="${styles.htmlClass}"><head><meta charset="utf-8">${styles.links.map(href => `<link rel="stylesheet" href="${href}">`).join("")}</head><body class="${styles.bodyClass}"><main class="mx-auto w-full max-w-2xl p-4">${markup}</main></body></html>`;
  const handler = async (route: import("@playwright/test").Route) => { await route.fulfill({ contentType: "text/html; charset=utf-8", body: html }); };
  await page.route(fixtureURL, handler);
  try {
    await page.goto(fixtureURL);
    await expect(page).toHaveURL(fixtureURL);
    await expect(page.locator("section")).toHaveAttribute("aria-labelledby", "recent-transactions-title");
    await page.evaluate(() => document.fonts.ready);
    for (const viewport of [{ width: 320, height: 568 }, { width: 390, height: 844 }, { width: 768, height: 1024 }, { width: 1024, height: 768 }, { width: 1440, height: 900 }]) {
      await page.setViewportSize(viewport);
      for (const theme of ["light", "dark"] as const) {
        await page.evaluate(value => document.documentElement.setAttribute("data-theme", value), theme);
        await expectRecentHistory(page, rows);
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(viewport.width);
        await page.getByRole("main").screenshot({ path: info.outputPath(`transactions-fixture-${theme}-${viewport.width}x${viewport.height}.png`) });
      }
    }
  } finally {
    await page.unroute(fixtureURL, handler);
    if (previousViewport) await page.setViewportSize(previousViewport);
    await page.goto(previousURL);
  }
}
