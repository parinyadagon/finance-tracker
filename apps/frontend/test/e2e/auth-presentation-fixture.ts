import { expect, type Page, type Request, type TestInfo } from "@playwright/test";

export const authViewports = [{ width: 320, height: 568 }, { width: 390, height: 844 }, { width: 768, height: 1024 }, { width: 1024, height: 768 }, { width: 1440, height: 900 }];

// Validate layout and keyboard without consuming a Sign Up or Login attempt.
export async function verifyAuthPresentation(page: Page, info: TestInfo, viewports = authViewports) {
  const originalViewport = page.viewportSize();
  const originalTheme = await page.locator("html").getAttribute("data-theme");
  const writes: Request[] = [];
  const record = (request: Request) => {
    if (request.method() === "POST" && /\/api\/auth\/(sign-up|login)$/.test(request.url())) writes.push(request);
  };
  page.on("request", record);
  try {
    for (const route of ["sign-up", "login"] as const) {
      const signup = route === "sign-up";
      const labels = signup ? ["ชื่อผู้ใช้", "อีเมล", "รหัสผ่าน", "ยืนยันรหัสผ่าน"] : ["อีเมลหรือชื่อผู้ใช้", "รหัสผ่าน"];
      const values = signup ? ["ui07_presentation", "ui07.presentation@example.com", "presentation-only", "presentation-only"] : ["ui07.presentation@example.com", "presentation-only"];
      const buttonName = signup ? "สร้างบัญชี" : "เข้าสู่ระบบ";
      await page.goto(`/${route}`);
      await expect(page.getByRole("heading", { name: signup ? "สร้างบัญชีใหม่" : "เข้าสู่ระบบ", exact: true })).toBeVisible();
      await expect.poll(async () => {
        await page.getByRole("button", { name: buttonName, exact: true }).click();
        return page.getByLabel(labels[0], { exact: true }).getAttribute("aria-invalid");
      }).toBe("true");
      await expect(page.getByLabel(labels[0], { exact: true })).toBeFocused();
      for (let index = 0; index < labels.length; index++) await page.getByLabel(labels[index], { exact: true }).fill(values[index]);
      for (const viewport of viewports) {
        await page.setViewportSize(viewport);
        for (const theme of ["light", "dark"] as const) {
          await page.getByRole("button", { name: theme === "light" ? "ใช้ธีมสว่าง" : "ใช้ธีมมืด", exact: true }).click();
          await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
          expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(viewport.width);
          const first = page.getByLabel(labels[0], { exact: true });
          await first.focus();
          for (let index = 0; index < labels.length; index++) {
            const input = page.getByLabel(labels[index], { exact: true });
            await expect(input).toBeFocused();
            await expect(input).toHaveValue(values[index]);
            const bounds = (await input.boundingBox())!;
            expect(bounds.x).toBeGreaterThanOrEqual(0);
            expect(bounds.x + bounds.width).toBeLessThanOrEqual(viewport.width);
            if (viewport.width < 768) expect(bounds.height).toBeGreaterThanOrEqual(44);
            if (labels[index].includes("รหัสผ่าน")) await expect(input).toHaveAttribute("type", "password");
            const outline = await input.evaluate(element => {
              const style = getComputedStyle(element);
              return { width: parseFloat(style.outlineWidth), style: style.outlineStyle };
            });
            expect(outline.width).toBeGreaterThanOrEqual(2);
            expect(outline.style).toBe("solid");
            await page.keyboard.press("Tab");
          }
          const button = page.getByRole("button", { name: buttonName, exact: true });
          await expect(button).toBeFocused();
          if (viewport.width < 768) expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(44);
          await page.screenshot({ path: info.outputPath(`auth-${route}-${theme}-${viewport.width}x${viewport.height}.png`), fullPage: true });
        }
      }
    }
    expect(writes).toHaveLength(0);
  } finally {
    page.off("request", record);
    if (originalViewport) await page.setViewportSize(originalViewport);
    const restore = originalTheme === "system" ? "ใช้ธีมตามระบบ" : originalTheme === "dark" ? "ใช้ธีมมืด" : "ใช้ธีมสว่าง";
    await page.getByRole("button", { name: restore, exact: true }).click();
  }
}
