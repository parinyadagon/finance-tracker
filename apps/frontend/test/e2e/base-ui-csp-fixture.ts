import { expect, type Page } from "@playwright/test";

export type BaseUICSPReceipt = {
  mode: "transfer" | "income" | "expense" | "transfer-client" | "transfer-reload";
  documentLifetimeMatches: boolean;
  stylesheetNonceMatches: boolean;
  stylesheetApplied: boolean;
  themePreserved: boolean;
};

export async function checkBaseUICSP(page: Page, receipts: BaseUICSPReceipt[]) {
  const initial = await page.evaluate(() => ({
    nonce: document.querySelector<HTMLScriptElement>("script[nonce]")?.nonce,
    theme: document.documentElement.dataset.theme,
  }));
  expect(Boolean(initial.nonce), "document has a framework script nonce").toBe(true);

  async function check(mode: BaseUICSPReceipt["mode"], label: string) {
    await page.getByLabel(label, { exact: true }).click();
    await expect(page.getByRole("listbox")).toBeVisible();
    const state = await page.evaluate(({ nonce, theme, reload }) => {
      const documentNonce = document.querySelector<HTMLScriptElement>("script[nonce]")?.nonce;
      const stylesheet = document.querySelector<HTMLStyleElement>('style[data-href="base-ui-disable-scrollbar"]');
      return {
        documentLifetimeMatches: Boolean(documentNonce) && (reload ? documentNonce !== nonce : documentNonce === nonce),
        stylesheetNonceMatches: Boolean(stylesheet?.nonce) && stylesheet?.nonce === documentNonce,
        stylesheetApplied: stylesheet?.sheet != null,
        themePreserved: document.documentElement.dataset.theme === theme,
      };
    }, { nonce: initial.nonce, theme: initial.theme, reload: mode === "transfer-reload" });
    receipts.push({ mode, ...state });
    expect(state).toEqual({ documentLifetimeMatches: true, stylesheetNonceMatches: true, stylesheetApplied: true, themePreserved: true });
    await page.keyboard.press("Escape");
    await expect(page.getByRole("listbox")).toHaveCount(0);
  }

  await check("transfer", "บัญชีต้นทาง");
  await page.getByRole("tab", { name: "รายรับ", exact: true }).click();
  await check("income", "บัญชีปลายทาง");
  await page.getByRole("tab", { name: "รายจ่าย", exact: true }).click();
  await check("expense", "บัญชีต้นทาง");
  await page.getByRole("tab", { name: "โอนเงิน", exact: true }).click();
  await check("transfer-client", "บัญชีปลายทาง");
  await page.reload();
  await expect(page.getByRole("heading", { name: "โอนเงิน", exact: true })).toBeVisible();
  await check("transfer-reload", "บัญชีต้นทาง");
  await expect(page.getByLabel("จำนวนเงิน (บาท)", { exact: true })).toHaveValue("");
}
