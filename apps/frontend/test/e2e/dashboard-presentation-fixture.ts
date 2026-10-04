import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import react from "@vitejs/plugin-react";
import { expect, type Page, type Route, type TestInfo } from "@playwright/test";
import type { AccountSummaryResponse } from "@/lib/api/generated/ledger";
import { authViewports } from "./auth-presentation-fixture";

// Actual Dashboard markup with controlled data; never changes Preview accounts.
export async function verifyDashboardStressPresentation(page: Page, info: TestInfo) {
  const originalURL = page.url(), originalViewport = page.viewportSize();
  const styles = await page.evaluate(() => ({ links: Array.from(document.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]')).map(link => link.href), html: document.documentElement.className, body: document.body.className }));
  expect(styles.links.length).toBeGreaterThan(0);
  const accounts: AccountSummaryResponse[] = Array.from({ length: 12 }, (_, index) => ({
    id: `presentation-${index}`, name: `${index + 1} ${index % 2 ? "A" : "ก"}`.padEnd(60, index % 2 ? "A" : "ก"), type: "bank",
    openingBalanceMinor: "0", balanceMinor: index === 0 ? "-99999999999999" : "99999999999999", trackingStartDate: "2026-10-01", version: 1, hasBeenUsed: false,
  }));
  const vitePath = createRequire(require.resolve("vitest/package.json")).resolve("vite");
  const { createServer } = await import(pathToFileURL(vitePath).href) as typeof import("vitest/node")["Vite"];
  const renderer = await createServer({ configFile: false, plugins: [react()], appType: "custom", server: { middlewareMode: true }, resolve: { alias: { "@": resolve(process.cwd()) } } });
  let markup: string;
  try {
    const { Dashboard } = await renderer.ssrLoadModule("/features/reporting/dashboard/dashboard.tsx");
    markup = renderToStaticMarkup(createElement(Dashboard, { accounts, month: "2026-10" }));
  } finally { await renderer.close(); }
  const url = new URL("/ui09-dashboard-presentation", originalURL).href;
  const handler = async (route: Route) => { await route.fulfill({ contentType: "text/html; charset=utf-8", body: `<!doctype html><html lang="th" class="${styles.html}"><head><meta charset="utf-8">${styles.links.map(href => `<link rel="stylesheet" href="${href}">`).join("")}</head><body class="${styles.body}"><main class="p-4">${markup}</main></body></html>` }); };
  await page.route(url, handler);
  try {
    await page.goto(url); await page.evaluate(() => document.fonts.ready);
    for (const viewport of authViewports) {
      await page.setViewportSize(viewport);
      for (const theme of ["light", "dark"] as const) {
        await page.locator("html").evaluate((element, value) => element.setAttribute("data-theme", value), theme);
        await expect(page.getByRole("heading", { level: 1 })).toHaveText("ภาพรวมเดือนตุลาคม 2026");
        await expect(page.getByLabel("ยอดเงินรวม ฿9,999,999,999,999.90")).toBeVisible();
        await expect(page.getByRole("list", { name: "บัญชีที่ใช้งาน" })).toHaveCount(1);
        await expect(page.getByRole("listitem")).toHaveCount(12);
        await expect(page.getByRole("alert")).toContainText("มียอดติดลบ");
        for (const account of accounts) await expect(page.getByText(account.name, { exact: true })).toBeVisible();
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(viewport.width);
        const overflow = await page.getByRole("main").evaluate(element => Array.from(element.querySelectorAll("p, li")).some(row => row.scrollWidth > row.clientWidth + 1));
        expect(overflow).toBe(false);
        await page.getByRole("main").screenshot({ path: info.outputPath(`ui09-dashboard-stress-${theme}-${viewport.width}x${viewport.height}.png`) });
      }
    }
  } finally {
    await page.unroute(url, handler);
    if (originalViewport) await page.setViewportSize(originalViewport);
    await page.goto(originalURL);
  }
}
