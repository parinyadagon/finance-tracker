import { expect, type Locator, type Page } from "@playwright/test";
import { dateDisplay, monthDisplay, parseDateValue } from "@/components/ui/date-value";
import { calendarMonthStep } from "@/test/calendar-navigation";

export async function chooseOption(page: Page, trigger: Locator, value: string | { index: number }) {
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

export async function chooseTime(page: Page, input: Locator, value: string) {
  await input.fill(value);
  await expect(input).toHaveValue(value);
  await input.press("Tab");
}

export async function chooseAccountType(page: Page, label: string) {
  const option = page.getByRole("button", { name: label, exact: true });
  if (await option.getAttribute("aria-pressed") !== "true") await option.click();
}
