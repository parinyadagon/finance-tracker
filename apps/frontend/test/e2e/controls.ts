import { expect, type Locator, type Page } from "@playwright/test";
import { dateDisplay, monthDisplay, parseDateValue } from "@/components/ui/date-value";
import { calendarMonthStep } from "@/test/calendar-navigation";

type OptionIndex = { index: number };

export async function chooseOption(page: Page, trigger: Locator, value: string | OptionIndex) {
  await trigger.click();
  const options = page.getByRole("option");
  const option = typeof value === "string" ? options.and(page.locator(`[data-value="${value}"]`)) : options.nth(value.index);
  const selected = await option.getAttribute("data-value");
  await option.click();
  await expect(trigger).toBeFocused();
  return selected ?? "";
}

export async function chooseDate(page: Page, trigger: Locator, value: string) {
  await trigger.click();
  const date = parseDateValue(value)!;
  const caption = monthDisplay.format(date);
  const popup = page.locator('[data-slot="popover-content"]').filter({ has: page.getByRole("grid") });
  await expect(popup).toBeVisible();
  for (let count = 0; !await popup.getByRole("grid", { name: caption, exact: true }).isVisible(); count++) {
    if (count > 120) throw new Error("Calendar month not reached");
    const grid = popup.getByRole("grid");
    const displayedCaption = await grid.getAttribute("aria-label");
    const days = await grid.locator("[data-day]").evaluateAll(elements => elements.map(element => element.getAttribute("data-day")));
    const step = calendarMonthStep(displayedCaption, days, value);
    if (!step) break;
    await popup.getByRole("button", { name: step, exact: true }).click();
    await expect(grid).not.toHaveAttribute("aria-label", displayedCaption!);
  }
  await popup.getByRole("grid", { name: caption, exact: true }).getByRole("button", { name: dateDisplay.format(date), exact: true }).click();
  await expect(trigger).toContainText(dateDisplay.format(date));
}

export function dateText(value: string) { return dateDisplay.format(parseDateValue(value)!); }

type DateRange = { from: string; to: string };

export async function chooseDateRange(page: Page, trigger: Locator, range: DateRange) {
  await trigger.click();
  const popup = page.getByRole("dialog", { name: "เลือกช่วงวันที่", exact: true });
  await expect(popup).toBeVisible();
  const clear = popup.getByRole("button", { name: "ล้างช่วงวันที่", exact: true });
  if (await clear.isEnabled()) await clear.click();
  async function selectDay(value: string) {
    const caption = monthDisplay.format(parseDateValue(value)!);
    for (let count = 0; !await popup.getByRole("grid", { name: caption, exact: true }).isVisible(); count++) {
      if (count > 120) throw new Error("Range Calendar month not reached");
      const grid = popup.getByRole("grid").first();
      const displayed = await grid.getAttribute("aria-label");
      const days = await grid.locator("[data-day]").evaluateAll(elements => elements.map(element => element.getAttribute("data-day")));
      const step = calendarMonthStep(displayed, days, value);
      if (!step) break;
      await popup.getByRole("button", { name: step, exact: true }).click();
      await expect(grid).not.toHaveAttribute("aria-label", displayed!);
    }
    await popup.getByRole("grid", { name: caption, exact: true }).getByRole("button", { name: dateText(value), exact: true }).click();
  }
  if (range.from) await selectDay(range.from);
  if (range.to && range.to !== range.from) await selectDay(range.to);
  if (!range.from && range.to) await popup.getByRole("button", { name: "ล้างวันเริ่มต้น", exact: true }).click();
  if (range.from && !range.to) await popup.getByRole("button", { name: "ล้างวันสิ้นสุด", exact: true }).click();
  await popup.getByRole("button", { name: "เสร็จสิ้น", exact: true }).click();
  await expect(trigger).toBeFocused();
}

export async function chooseTime(page: Page, input: Locator, value: string) {
  await input.fill(value);
  await expect(input).toHaveValue(value);
  await input.press("Tab");
}

export async function chooseAccountType(page: Page, label: string) {
  const option = page.getByRole("button", { name: label, exact: true });
  if (await option.getAttribute("aria-pressed") !== "true") await option.click();
}
