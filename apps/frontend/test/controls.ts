import { fireEvent, screen } from "@testing-library/react";
import type { UserEvent } from "@testing-library/user-event";
import { dateDisplay, monthDisplay, parseDateValue } from "@/components/ui/date-value";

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
  // Fixtures use nearby dates; exercise the real month-navigation controls.
  for (let count = 0; !screen.queryByRole("grid", { name: caption }); count++) {
    if (count > 120) throw new Error(`Calendar month not reached: ${caption}`);
    const current = screen.getAllByRole("button").find((item) => item.dataset.day);
    const displayed = parseDateValue(current!.dataset.day!)!;
    const next = date > displayed;
    await user.click(screen.getByRole("button", { name: next ? "เดือนถัดไป" : "เดือนก่อน" }));
  }
  await user.click(screen.getByRole("button", { name: dateDisplay.format(date) }));
}

export async function selectTime(user: UserEvent, input: HTMLElement, value: string) {
  // Native time input events are simulated as a whole value in jsdom.
  fireEvent.change(input, { target: { value } });
  await user.tab();
}
