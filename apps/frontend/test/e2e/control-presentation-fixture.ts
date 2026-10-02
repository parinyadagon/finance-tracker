import { expect, type Page, type TestInfo } from "@playwright/test";

export async function verifyControlPresentation(page: Page, testInfo: TestInfo, name: string, selectLabels: string[], dateLabel: string) {
  const originalViewport = page.viewportSize();
  const originalTheme = await page.locator("html").getAttribute("data-theme");
  for (const viewport of [{ width: 390, height: 844 }, { width: 768, height: 1024 }, { width: 1024, height: 768 }, { width: 1440, height: 900 }]) {
    await page.setViewportSize(viewport);
    for (const theme of ["light", "dark"] as const) {
      await page.getByRole("button", { name: theme === "light" ? "ใช้ธีมสว่าง" : "ใช้ธีมมืด", exact: true }).click();
      await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
      for (const label of [...selectLabels, dateLabel]) {
        const trigger = page.getByLabel(label, { exact: true });
        if (label === dateLabel) expect(await trigger.evaluate((element) => getComputedStyle(element).borderRadius)).toBe("10px");
        await trigger.click();
        const popup = page.getByRole(label === dateLabel ? "dialog" : "listbox");
        await expect(popup).toBeVisible();
        const bounds = (await popup.boundingBox())!;
        expect(bounds.x).toBeGreaterThanOrEqual(0);
        expect(bounds.x + bounds.width).toBeLessThanOrEqual(viewport.width);
        expect(bounds.y).toBeGreaterThanOrEqual(0);
        expect(bounds.y + bounds.height).toBeLessThanOrEqual(viewport.height);
        if (viewport.width < 768) {
          const dayOrOption = label === dateLabel ? popup.locator("button[data-day]").first() : popup.getByRole("option").first();
          // Wait for the popup's opening scale animation to finish before measuring.
          await expect.poll(async () => (await dayOrOption.boundingBox())!.height).toBeGreaterThanOrEqual(44);
        }
        await page.screenshot({ path: testInfo.outputPath(`${name}-${theme}-${viewport.width}x${viewport.height}-${label === dateLabel ? "calendar" : selectLabels.indexOf(label)}.png`), fullPage: false });
        if (label !== dateLabel) {
          const last = popup.getByRole("option").last();
          await last.scrollIntoViewIfNeeded();
          const lastBounds = (await last.boundingBox())!;
          const listBounds = (await popup.boundingBox())!;
          expect(lastBounds.y + lastBounds.height).toBeLessThanOrEqual(listBounds.y + listBounds.height + 1);
        }
        await page.keyboard.press("Escape");
        await expect(trigger).toBeFocused();
      }
      if (name === "income" || name === "expense") {
        const input = page.getByLabel("เวลา (Asia/Bangkok)", { exact: true });
        await expect(input).toHaveAttribute("type", "time");
        await expect(input).toHaveAttribute("step", "1");
        expect(await input.evaluate((element) => getComputedStyle(element).borderRadius)).toBe("10px");
        const value = await input.inputValue();
        await input.focus(); await expect(input).toBeFocused();
        await expect(input).toHaveValue(value);
        if (viewport.width < 768) expect((await input.boundingBox())!.height).toBeGreaterThanOrEqual(44);
        await page.screenshot({ path: testInfo.outputPath(`${name}-${theme}-${viewport.width}x${viewport.height}-time-input.png`), fullPage: false });
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(viewport.width);
    }
  }
  if (originalViewport) await page.setViewportSize(originalViewport);
  await page.getByRole("button", { name: originalTheme === "dark" ? "ใช้ธีมมืด" : "ใช้ธีมสว่าง", exact: true }).click();
}
