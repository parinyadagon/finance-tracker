import { fireEvent, screen, within } from "@testing-library/react";
import type { UserEvent } from "@testing-library/user-event";
import { dateDisplay, monthDisplay, parseDateValue } from "@/components/ui/date-value";
import { calendarMonthStep } from "./calendar-navigation";

export async function selectValue(user: UserEvent, trigger: HTMLElement, value: string) {
  await user.click(trigger);
  const options = await screen.findAllByRole("option");
  const option = options.find((item) => item.dataset.value === value);
  if (!option) throw new Error(`Option not found: ${value}`);
  await user.click(option);
}

export async function selectDate(user: UserEvent, trigger: HTMLElement, value: string) {
  await user.click(trigger);
  const date = parseDateValue(value)!;
  const caption = monthDisplay.format(date);
  const popup = screen.getByRole("grid").closest<HTMLElement>('[data-slot="popover-content"]');
  if (!popup) throw new Error("Open Calendar popup not found");
  const calendar = within(popup);
  // Fixtures use nearby dates; exercise the real month-navigation controls.
  for (let count = 0; !calendar.queryByRole("grid", { name: caption }); count++) {
    if (count > 120) throw new Error(`Calendar month not reached: ${caption}`);
    const grid = calendar.getByRole("grid");
    const step = calendarMonthStep(grid.getAttribute("aria-label"), within(grid).getAllByRole("button").map(button => button.dataset.day), value);
    if (!step) break;
    await user.click(calendar.getByRole("button", { name: step }));
  }
  await user.click(within(calendar.getByRole("grid", { name: caption })).getByRole("button", { name: dateDisplay.format(date) }));
}

export async function selectTime(user: UserEvent, input: HTMLElement, value: string) {
  // Native time input events are simulated as a whole value in jsdom.
  fireEvent.change(input, { target: { value } });
  await user.tab();
}
