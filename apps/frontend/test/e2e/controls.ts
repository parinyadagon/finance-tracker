import { expect, type Locator, type Page } from "@playwright/test";
import { dateDisplay, monthDisplay, parseDateValue } from "@/components/ui/date-value";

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
  for (let count = 0; !await page.getByRole("grid", { name: monthDisplay.format(date), exact: true }).isVisible(); count++) {
    if (count > 120) throw new Error("Calendar month not reached");
    const displayed = parseDateValue((await page.locator("[data-day]").first().getAttribute("data-day"))!)!;
    await page.getByRole("button", { name: date > displayed ? "เดือนถัดไป" : "เดือนก่อน", exact: true }).click();
  }
  await page.getByRole("button", { name: dateDisplay.format(date), exact: true }).click();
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
