import { expect, type Page, type Request, type TestInfo } from "@playwright/test";
import { authViewports } from "./auth-presentation-fixture";

// Read-only inspection of an already loaded page. It never submits a form.
export async function verifyUIPresentation(page: Page, info: TestInfo, name: string, viewports = authViewports) {
  const originalViewport = page.viewportSize();
  const originalTheme = await page.locator("html").getAttribute("data-theme");
  const mutations: Request[] = [];
  const record = (request: Request) => {
    if (new URL(request.url()).pathname.startsWith("/api/") && !["GET", "HEAD", "OPTIONS"].includes(request.method())) mutations.push(request);
  };
  page.on("request", record);
  const receipts = [];
  const setTheme = async (theme: string) => {
    const label = theme === "system" ? "ใช้ธีมตามระบบ" : theme === "dark" ? "ใช้ธีมมืด" : "ใช้ธีมสว่าง";
    const control = page.getByRole("button", { name: label, exact: true });
    if (await control.count()) await control.click();
    else {
      // Standalone System Status has no shell/theme control: use its real SSR cookie.
      await page.context().addCookies([{ name: "finance_theme", value: theme, url: new URL(page.url()).origin, secure: true, sameSite: "Strict" }]);
      await page.reload();
    }
  };
  try {
    await page.evaluate(() => document.fonts.ready);
    for (const viewport of viewports) {
      await page.setViewportSize(viewport);
      for (const theme of ["light", "dark"] as const) {
        await setTheme(theme);
        await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(viewport.width);
        await expect(page.getByRole("main")).toHaveCount(1);
        await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
        for (const input of await page.locator('main input:visible:not([aria-hidden="true"]), main textarea:visible, main [role="combobox"]:visible').all()) {
          expect(await input.evaluate(element => {
            const control = element as HTMLInputElement;
            return Boolean(control.labels?.length || control.getAttribute("aria-label") || control.getAttribute("aria-labelledby"));
          })).toBe(true);
        }
        const controls = page.locator('main [data-slot="button"]:visible:not(:disabled), main input:visible:not(:disabled):not([aria-hidden="true"]), main textarea:visible:not(:disabled), main [role="combobox"]:visible:not([aria-disabled="true"])');
        for (const control of await controls.all()) {
          if (viewport.width < 768) expect((await control.boundingBox())!.height).toBeGreaterThanOrEqual(44);
        }
        const nav = page.getByRole("navigation", { name: "เมนูหลัก", exact: true });
        if (await nav.count()) {
          await expect(nav).toHaveCount(1);
          await expect(nav.locator('[aria-current="page"]')).toHaveCount(1);
          const main = page.getByRole("main");
          if (viewport.width < 768) {
            expect(await main.evaluate(element => parseFloat(getComputedStyle(element).paddingBottom))).toBeGreaterThanOrEqual(96);
            for (const link of await nav.getByRole("link").all()) {
              const bounds = (await link.boundingBox())!;
              expect(bounds.width).toBeGreaterThanOrEqual(44);
              expect(bounds.height).toBeGreaterThanOrEqual(44);
            }
          }
        }
        // Tab through the page without activating actions or changing drafts.
        const focusable = page.locator('a[href]:visible, button:visible:not(:disabled), input:visible:not(:disabled):not([aria-hidden="true"]), textarea:visible:not(:disabled)');
        const first = focusable.first();
        await first.focus();
        await page.keyboard.press("Tab");
        let keyboardChecks = 0;
        const count = await focusable.count();
        // Include the browser's body/chrome stop when cycling a one-control page.
        for (let index = 0; index <= count; index++) {
          const focus = await page.evaluate(() => {
            const element = document.activeElement;
            if (!(element instanceof HTMLElement) || element === document.body) return null;
            const style = getComputedStyle(element);
            return { width: parseFloat(style.outlineWidth), style: style.outlineStyle };
          });
          if (focus) {
            expect(focus.width).toBeGreaterThanOrEqual(2);
            expect(focus.style).toBe("solid");
            keyboardChecks++;
          }
          await page.keyboard.press("Tab");
        }
        expect(keyboardChecks).toBeGreaterThan(0);
        await page.getByRole("main").evaluate(element => element.scrollIntoView());
        await page.screenshot({ path: info.outputPath(`ui09-${name}-${theme}-${viewport.width}x${viewport.height}.png`), fullPage: true,
          mask: [page.locator("aside p"), page.locator("input[readonly]")] });
        receipts.push({ viewport, theme, keyboardChecks });
      }
    }
    expect(mutations).toHaveLength(0);
    return { page: name, mutations: mutations.length, checks: receipts };
  } finally {
    page.off("request", record);
    if (!page.isClosed()) {
      if (originalViewport) await page.setViewportSize(originalViewport);
      await setTheme(originalTheme ?? "system");
    }
  }
}

export async function measureSemanticContrast(page: Page) {
  return page.evaluate(() => {
    const canvas = document.createElement("canvas"); canvas.width = canvas.height = 1;
    const context = canvas.getContext("2d", { willReadFrequently: true })!;
    const style = getComputedStyle(document.documentElement);
    const color = (token: string): number[] => {
      context.clearRect(0, 0, 1, 1); context.fillStyle = style.getPropertyValue(token).trim(); context.fillRect(0, 0, 1, 1);
      return Array.from(context.getImageData(0, 0, 1, 1).data).slice(0, 3);
    };
    const luminance = (rgb: number[]) => rgb.map(value => {
      const channel = value / 255; return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
    }).reduce((sum, value, index) => sum + value * [0.2126, 0.7152, 0.0722][index], 0);
    const pairs: [string, string, number][] = [
      ["--foreground", "--background", 4.5], ["--foreground", "--card", 4.5],
      ["--muted-foreground", "--background", 4.5], ["--muted-foreground", "--card", 4.5],
      ["--muted-foreground", "--hero-end", 4.5], ["--primary-foreground", "--primary", 4.5],
      ["--primary-foreground", "--primary-hover", 4.5], ["--primary-foreground", "--primary-pressed", 4.5],
      ["--action-foreground", "--card", 4.5], ["--destructive", "--card", 4.5],
      ["--warning-foreground", "--warning", 4.5], ["--success-foreground", "--success", 4.5],
      ["--ring", "--card", 3], ["--ring", "--background", 3], ["--input", "--card", 3],
    ];
    return pairs.map(([foreground, background, minimum]) => {
      const light = luminance(color(foreground)), dark = luminance(color(background));
      return { foreground, background, minimum, ratio: (Math.max(light, dark) + 0.05) / (Math.min(light, dark) + 0.05) };
    });
  });
}
