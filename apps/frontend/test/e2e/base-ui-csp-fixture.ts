import { expect, type Page } from "@playwright/test";

export type BaseUICSPReceipt = {
  mode: "transfer" | "income" | "expense" | "transfer-client" | "transfer-reload";
  documentLifetimeMatches: boolean;
  stylesheetNonceMatches: boolean;
  stylesheetApplied: boolean;
  themePreserved: boolean;
  scrollbarHidden: boolean;
  desktopScrollLocked: boolean;
  focusReturned: boolean;
};

export async function checkBaseUICSP(page: Page, receipts: BaseUICSPReceipt[]) {
  const initial = await page.evaluate(() => ({
    nonce: document.querySelector<HTMLScriptElement>("script[nonce]")?.nonce,
    theme: document.documentElement.dataset.theme,
  }));
  expect(Boolean(initial.nonce), "document has a framework script nonce").toBe(true);

  async function check(mode: BaseUICSPReceipt["mode"], label: string) {
    const trigger = page.getByLabel(label, { exact: true });
    await trigger.click();
    await expect(page.getByRole("listbox")).toBeVisible();
    await expect.poll(() => page.evaluate(() => {
      const list = document.querySelector(".base-ui-disable-scrollbar");
      const html = document.documentElement;
      const body = document.body;
      const htmlStyles = getComputedStyle(html);
      const bodyStyles = getComputedStyle(body);
      const htmlOwnsOverflow = /auto|scroll|overlay|hidden|clip/.test(`${htmlStyles.overflow}${htmlStyles.overflowY}${htmlStyles.overflowX}`) && !["inline", "contents"].includes(htmlStyles.display);
      const viewportStyles = htmlOwnsOverflow ? htmlStyles : bodyStyles;
      return {
        scrollbarHidden: list !== null && getComputedStyle(list).scrollbarWidth === "none",
        desktopScrollLocked: /hidden|clip/.test(viewportStyles.overflowY) || (html.hasAttribute("data-base-ui-scroll-locked") && bodyStyles.overflowY === "hidden" && body.getBoundingClientRect().height <= innerHeight),
      };
    })).toEqual({ scrollbarHidden: true, desktopScrollLocked: true });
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
    expect(state).toEqual({ documentLifetimeMatches: true, stylesheetNonceMatches: true, stylesheetApplied: true, themePreserved: true });
    await page.keyboard.press("Escape");
    await expect(page.getByRole("listbox")).toHaveCount(0);
    await expect(trigger).toBeFocused();
    receipts.push({ mode, ...state, scrollbarHidden: true, desktopScrollLocked: true, focusReturned: true });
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
