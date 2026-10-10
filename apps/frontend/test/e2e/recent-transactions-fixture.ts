import { expect, type Page, type TestInfo } from "@playwright/test";
import type { TransactionSummaryResponse } from "@/lib/api/generated/ledger";
import { formatTransactionInstant } from "@/features/transactions/recent/presentation";

const labels: Record<string, string> = { income: "รายรับ", expense: "รายจ่าย", transfer: "โอนเงิน", adjustment: "ปรับยอด" };
const viewports = [
  { width: 320, height: 568 }, { width: 390, height: 844 },
  { width: 768, height: 1024 }, { width: 1024, height: 768 }, { width: 1440, height: 900 },
];

export async function readRecentHistory(page: Page): Promise<TransactionSummaryResponse[]> {
  return page.evaluate(async () => {
    const response = await fetch("/api/transactions/recent", { cache: "no-store" });
    if (!response.ok) throw new Error(`Recent history read failed: ${response.status}`);
    return response.json();
  });
}

export async function expectRecentHistory(page: Page, transactions: TransactionSummaryResponse[]) {
  expect(transactions.length).toBeLessThanOrEqual(20);
  const section = page.getByRole("region", { name: "รายการล่าสุด", exact: true });
  await expect(section).toBeVisible();
  const list = section.getByRole("list");
  if (!transactions.length) {
    await expect(section.getByText("ยังไม่มีรายการ", { exact: true })).toBeVisible();
    await expect(list).toHaveCount(0);
    await expect(section.getByText(/฿0\.00/)).toHaveCount(0);
    return;
  }
  // A single list is exposed to accessibility APIs at every breakpoint.
  await expect(list).toHaveCount(1);
  expect(await section.locator("ul").count()).toBe(1);
  const rows = list.getByRole("listitem");
  await expect(rows).toHaveCount(transactions.length);
  for (const [index, transaction] of transactions.entries()) {
    const row = rows.nth(index);
    await expect(row.getByRole("heading", { level: 3 })).toHaveText(`${labels[transaction.type]} · ${transaction.categoryName ?? "ไม่มีหมวดหมู่"}`);
    const content = row.locator('[data-slot="card-content"]');
    const sign = transaction.type === "expense" || (transaction.type === "adjustment" && transaction.sourceAccountId !== null)
      ? "−" : transaction.type === "income" || (transaction.type === "adjustment" && transaction.destinationAccountId !== null) ? "+" : "";
    const minor = BigInt(transaction.amountMinor);
    const whole = (minor / BigInt(100)).toLocaleString("th-TH", { numberingSystem: "latn" });
    const fraction = (minor % BigInt(100)).toString().padStart(2, "0");
    await expect(content.locator("p").nth(0)).toHaveText(`${sign}฿${whole}.${fraction}`);
    await expect(content.locator("p").nth(1)).toHaveText([transaction.sourceAccountName, transaction.destinationAccountName].filter(Boolean).join(" → "));
    await expect(content.locator("p")).toHaveCount(transaction.note ? 3 : 2);
    if (transaction.note) {
      // Preserve full text/newlines rather than testing a truncated preview.
      expect(await content.locator("p").nth(2).textContent()).toBe(transaction.note);
    }
    await expect(row.locator("time")).toHaveAttribute("datetime", transaction.occurredAt);
    await expect(row.locator("time")).toHaveText(formatTransactionInstant(transaction.occurredAt));
    const violations = await row.evaluate((element) => {
      const bounds = element.getBoundingClientRect();
      const errors: string[] = [];
      if (element.scrollWidth > element.clientWidth + 1) errors.push("row overflow");
      for (const text of element.querySelectorAll("h3, p, time")) {
        const range = document.createRange();
        range.selectNodeContents(text);
        for (const rect of range.getClientRects()) {
          if (rect.left < bounds.left - 1 || rect.right > bounds.right + 1) errors.push("text overflow");
        }
      }
      const paragraphs = element.querySelectorAll('[data-slot="card-content"] p');
      const amount = paragraphs[0].getBoundingClientRect();
      for (const paragraph of Array.from(paragraphs).slice(1)) {
        if (paragraph.getBoundingClientRect().top < amount.bottom - 1) errors.push("amount overlap");
      }
      return errors;
    });
    expect(violations).toEqual([]);
  }
}

export async function verifyRecentTransactionPresentation(page: Page, transactions: TransactionSummaryResponse[], info: TestInfo, name = "transactions") {
  const originalViewport = page.viewportSize();
  const originalTheme = await page.locator("html").getAttribute("data-theme");
  try {
    for (const viewport of viewports) {
      await page.setViewportSize(viewport);
      for (const theme of ["light", "dark"] as const) {
        await page.getByRole("button", { name: theme === "light" ? "ใช้ธีมสว่าง" : "ใช้ธีมมืด", exact: true }).click();
        await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
        await expectRecentHistory(page, transactions);
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(viewport.width);
        const action = page.getByRole("main").getByRole("button", { name: "บันทึกรายรับ", exact: true });
        await action.focus();
        await page.keyboard.press("Shift+Tab");
        await page.keyboard.press("Tab");
        await expect(action).toBeFocused();
        const focus = await action.evaluate((element) => {
          const style = getComputedStyle(element);
          return { width: parseFloat(style.outlineWidth), style: style.outlineStyle };
        });
        expect(focus.width).toBeGreaterThanOrEqual(2);
        expect(focus.style).toBe("solid");
        if (viewport.width < 768) {
          const bounds = (await action.boundingBox())!;
          expect(bounds.height).toBeGreaterThanOrEqual(44);
          const navigation = (await page.getByRole("navigation", { name: "เมนูหลัก", exact: true }).boundingBox())!;
          expect(bounds.y + bounds.height).toBeLessThanOrEqual(navigation.y);
          await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
          const last = page.getByRole("region", { name: "รายการล่าสุด" }).getByRole("listitem").last();
          if (transactions.length) {
            const lastBounds = (await last.boundingBox())!;
            expect(lastBounds.y + lastBounds.height).toBeLessThanOrEqual(navigation.y);
          }
        }
        await page.evaluate(() => window.scrollTo(0, 0));
        await page.getByRole("main").screenshot({ path: info.outputPath(`${name}-${theme}-${viewport.width}x${viewport.height}.png`) });
      }
    }
  } finally {
    if (originalViewport) await page.setViewportSize(originalViewport);
    const originalThemeAction = originalTheme === "system" ? "ใช้ธีมตามระบบ" : originalTheme === "dark" ? "ใช้ธีมมืด" : "ใช้ธีมสว่าง";
    await page.getByRole("button", { name: originalThemeAction, exact: true }).click();
  }
}

export async function verifyRecentTransactions(page: Page, info: TestInfo) {
  // Recent history remains on the create screen; /transactions now owns the
  // paginated FT-12 list and is validated by transaction-list-fixture.ts.
  await page.goto("/transactions/new");
  await expect(page.getByRole("heading", { name: "เพิ่มรายรับ", exact: true })).toBeVisible();
  const snapshot = await readRecentHistory(page);
  await expectRecentHistory(page, snapshot);
  await page.reload();
  await expect(page.getByRole("heading", { name: "เพิ่มรายรับ", exact: true })).toBeVisible();
  expect(await readRecentHistory(page)).toEqual(snapshot);
  await verifyRecentTransactionPresentation(page, snapshot, info);
  const action = page.getByRole("navigation", { name: "เมนูหลัก", exact: true }).getByRole("link", { name: "รายการ", exact: true });
  await action.focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/transactions$/);
  await expect(page.getByRole("heading", { name: "รายการธุรกรรม", exact: true })).toBeVisible();
}
