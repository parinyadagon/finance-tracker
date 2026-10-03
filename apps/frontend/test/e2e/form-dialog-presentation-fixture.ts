import { expect, type Page, type TestInfo } from "@playwright/test";

export async function verifyFormDialogPresentation(page: Page, testInfo: TestInfo, name: "accounts" | "password", triggerLabel: string, fieldLabel: string) {
  const originalViewport = page.viewportSize();
  const originalTheme = await page.locator("html").getAttribute("data-theme");
  const dialog = page.locator('[data-slot="dialog-content"]');
  const trigger = page.getByRole("button", { name: triggerLabel, exact: true });
  if (await dialog.isVisible()) await dialog.getByRole("button", { name: "ปิด", exact: true }).click();
  for (const viewport of [{ width: 320, height: 568 }, { width: 390, height: 844 }, { width: 768, height: 1024 }, { width: 1024, height: 768 }, { width: 1440, height: 900 }]) {
    await page.setViewportSize(viewport);
    for (const theme of ["light", "dark"] as const) {
      await page.getByRole("button", { name: theme === "light" ? "ใช้ธีมสว่าง" : "ใช้ธีมมืด", exact: true }).click();
      await trigger.click();
      await expect(dialog).toBeVisible();
      const bounds = (await dialog.boundingBox())!;
      expect(bounds.x).toBeGreaterThanOrEqual(0);
      expect(bounds.y).toBeGreaterThanOrEqual(0);
      expect(bounds.x + bounds.width).toBeLessThanOrEqual(viewport.width + 0.5);
      expect(bounds.y + bounds.height).toBeLessThanOrEqual(viewport.height + 0.5);
      if (viewport.width < 768) {
        expect(bounds.width).toBe(viewport.width); expect(bounds.height).toBe(viewport.height);
        for (const control of [page.getByLabel(fieldLabel, { exact: true }), dialog.getByRole("button", { name: "ปิดหน้าต่าง", exact: true }), dialog.getByRole("button", { name: "ปิด", exact: true })]) {
          expect((await control.boundingBox())!.height).toBeGreaterThanOrEqual(44);
        }
      } else {
        expect(bounds.width).toBeLessThanOrEqual(name === "accounts" ? 512 : 448);
        await page.mouse.click(1, 1);
        await expect(dialog).toBeVisible();
      }
      expect(await dialog.evaluate((element) => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(1);
      const body = dialog.locator("form > div").nth(1);
      const header = dialog.locator('[data-slot="dialog-header"]');
      const footer = dialog.locator('[data-slot="dialog-footer"]');
      const headerBefore = (await header.boundingBox())!;
      const footerBefore = (await footer.boundingBox())!;
      await body.evaluate((element) => { element.scrollTop = element.scrollHeight; });
      expect(await body.evaluate((element) => element.scrollHeight <= element.clientHeight || element.scrollTop > 0)).toBe(true);
      expect((await header.boundingBox())!.y).toBe(headerBefore.y);
      expect((await footer.boundingBox())!.y).toBe(footerBefore.y);
      expect(footerBefore.y + footerBefore.height).toBeLessThanOrEqual(viewport.height + 0.5);
      await body.evaluate((element) => { element.scrollTop = 0; });
      await dialog.getByRole("button", { name: "ปิดหน้าต่าง", exact: true }).focus();
      await page.keyboard.press("Tab");
      await expect(page.getByLabel(fieldLabel, { exact: true })).toBeFocused();
      await page.keyboard.press("Shift+Tab");
      await expect(dialog.getByRole("button", { name: "ปิดหน้าต่าง", exact: true })).toBeFocused();
      await page.screenshot({ path: testInfo.outputPath(`dialog-${name}-${theme}-${viewport.width}x${viewport.height}.png`), fullPage: false,
        mask: [page.locator("aside p"), page.locator("input[readonly]")] });
      await page.keyboard.press("Escape");
      await expect(dialog).not.toBeVisible();
      await expect(trigger).toBeFocused();
    }
  }
  if (originalViewport) await page.setViewportSize(originalViewport);
  await page.getByRole("button", { name: originalTheme === "dark" ? "ใช้ธีมมืด" : "ใช้ธีมสว่าง", exact: true }).click();
  if (name === "accounts") await trigger.click();
}
