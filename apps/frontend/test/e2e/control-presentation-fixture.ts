import { expect, type Locator, type Page, type TestInfo } from "@playwright/test";
import { chooseDate, dateText } from "./controls";

async function waitForPopupAnimation(popup: Locator) {
  await popup.evaluate(async (element) => {
    await Promise.all(element.getAnimations().map((animation) => animation.finished.catch(() => {})));
  });
}

async function verifyNarrowCalendar(page: Page, trigger: Locator, popup: Locator, testInfo: TestInfo, name: string, theme: string) {
  const calendar = popup.locator('[data-slot="calendar"]');
  await expect.poll(() => popup.evaluate((element) => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(1);
  await expect.poll(() => calendar.evaluate((element) => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(1);
  const bounds = (await popup.boundingBox())!;
  expect(bounds.x).toBeGreaterThanOrEqual(3.5);
  expect(bounds.x + bounds.width).toBeLessThanOrEqual(316.5);
  const original = (await popup.locator('button[data-selected-single="true"]').getAttribute("data-day"))!;
  const caption = (await popup.getByRole("grid").getAttribute("aria-label"))!;
  await popup.getByRole("button", { name: "เดือนถัดไป", exact: true }).click();
  await expect(popup.getByRole("grid")).not.toHaveAttribute("aria-label", caption);
  await popup.getByRole("button", { name: "เดือนก่อน", exact: true }).click();
  await expect(popup.getByRole("grid")).toHaveAttribute("aria-label", caption);

  // Exercise both edge columns without horizontal panning, then restore the draft.
  for (const column of [0, 6]) {
    const week = popup.locator("tbody tr").nth(1).locator("button[data-day]");
    await expect(week).toHaveCount(7);
    await waitForPopupAnimation(popup);
    await expect.poll(async () => {
      const day = (await week.first().boundingBox())!;
      return Math.min(day.width, day.height);
    }).toBeGreaterThanOrEqual(44);
    const currentBounds = (await popup.boundingBox())!;
    for (const button of await week.all()) {
      const day = (await button.boundingBox())!;
      expect(day.width).toBeGreaterThanOrEqual(44); expect(day.height).toBeGreaterThanOrEqual(44);
      expect(day.x).toBeGreaterThanOrEqual(currentBounds.x);
      expect(day.x + day.width).toBeLessThanOrEqual(currentBounds.x + currentBounds.width + 0.5);
    }
    const button = week.nth(column);
    const value = (await button.getAttribute("data-day"))!;
    if (column === 6) {
      // Home/End exercise the Calendar keyboard navigation into the last column.
      await popup.locator('button[data-selected-single="true"]').focus();
      await page.keyboard.press("Home"); await page.keyboard.press("End");
      const focused = popup.locator("button[data-day]:focus");
      const focusStyle = await focused.evaluate((element) => {
        const style = getComputedStyle(element);
        return { width: parseFloat(style.outlineWidth), offset: parseFloat(style.outlineOffset), style: style.outlineStyle };
      });
      expect(focusStyle.width).toBeGreaterThanOrEqual(2);
      expect(focusStyle.style).toBe("solid"); expect(focusStyle.offset + focusStyle.width).toBeLessThanOrEqual(0);
      const keyboardValue = (await focused.getAttribute("data-day"))!;
      await page.screenshot({ path: testInfo.outputPath(`${name}-${theme}-320x568-calendar-focus.png`), fullPage: false,
        mask: [page.locator("aside p"), page.locator("input[readonly]")] });
      await page.keyboard.press("Enter");
      await expect(trigger).toContainText(dateText(keyboardValue));
    } else {
      await button.click(); await expect(trigger).toContainText(dateText(value));
    }
    await expect(trigger).toBeFocused();
    await chooseDate(page, trigger, original);
    await trigger.click(); await expect(popup).toBeVisible();
  }
  console.info(`Calendar 320px ${name}/${theme}: popup=${Math.round(bounds.width)}, no horizontal overflow, 7 columns >=44px`);
}

export async function verifyControlPresentation(page: Page, testInfo: TestInfo, name: string, selectLabels: string[], dateLabel: string, calendarDialogName = `เลือก${dateLabel}`) {
  const originalViewport = page.viewportSize();
  const originalTheme = await page.locator("html").getAttribute("data-theme");
  for (const viewport of [{ width: 320, height: 568 }, { width: 390, height: 844 }, { width: 768, height: 1024 }, { width: 1024, height: 768 }, { width: 1440, height: 900 }]) {
    await page.setViewportSize(viewport);
    for (const theme of ["light", "dark"] as const) {
      if (name === "accounts") await page.getByRole("button", { name: "ปิด", exact: true }).click();
      await page.getByRole("button", { name: theme === "light" ? "ใช้ธีมสว่าง" : "ใช้ธีมมืด", exact: true }).click();
      await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
      if (name === "accounts") await page.getByRole("button", { name: "เพิ่มบัญชีใหม่", exact: true }).click();
      for (const label of [...selectLabels, dateLabel]) {
        const trigger = page.getByLabel(label, { exact: true });
        if (label === dateLabel) expect(await trigger.evaluate((element) => getComputedStyle(element).borderRadius)).toBe("10px");
        await trigger.click();
        const popup = label === dateLabel ? page.getByRole("dialog", { name: calendarDialogName, exact: true }) : page.getByRole("listbox");
        await expect(popup).toBeVisible();
        await waitForPopupAnimation(popup);
        if (name === "accounts" && label === dateLabel) {
          expect(await popup.evaluate((element) => {
            const bounds = element.getBoundingClientRect();
            return element.contains(document.elementFromPoint(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2));
          })).toBe(true);
        }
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
        await page.screenshot({ path: testInfo.outputPath(`${name}-${theme}-${viewport.width}x${viewport.height}-${label === dateLabel ? "calendar" : selectLabels.indexOf(label)}.png`), fullPage: false,
          mask: [page.locator("aside p"), page.locator("input[readonly]")] });
        if (label === dateLabel && viewport.width === 320) await verifyNarrowCalendar(page, trigger, popup, testInfo, name, theme);
        if (label !== dateLabel) {
          const last = popup.getByRole("option").last();
          await last.scrollIntoViewIfNeeded();
          const lastBounds = (await last.boundingBox())!;
          const listBounds = (await popup.boundingBox())!;
          expect(lastBounds.y + lastBounds.height).toBeLessThanOrEqual(listBounds.y + listBounds.height + 1);
        }
        await page.keyboard.press("Escape");
        await expect(trigger).toBeFocused();
        if (name === "accounts") await expect(page.locator('[data-slot="dialog-content"]')).toBeVisible();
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
        await page.screenshot({ path: testInfo.outputPath(`${name}-${theme}-${viewport.width}x${viewport.height}-time-input.png`), fullPage: false,
          mask: [page.locator("aside p"), page.locator("input[readonly]")] });
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(viewport.width);
    }
  }
  if (originalViewport) await page.setViewportSize(originalViewport);
  if (name === "accounts") await page.getByRole("button", { name: "ปิด", exact: true }).click();
  await page.getByRole("button", { name: originalTheme === "dark" ? "ใช้ธีมมืด" : "ใช้ธีมสว่าง", exact: true }).click();
  if (name === "accounts") await page.getByRole("button", { name: "เพิ่มบัญชีใหม่", exact: true }).click();
}
