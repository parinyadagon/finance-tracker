import { monthDisplay, parseDateValue } from "@/components/ui/date-value";

// Calendar grids contain outside days. Match a civil date to the actual grid
// caption before comparing month indices; the first cell is not the month owner.
export function calendarMonthStep(caption: string | null, days: readonly (string | null | undefined)[], targetValue: string) {
  const target = parseDateValue(targetValue);
  if (!target) throw new Error(`Invalid Calendar target: ${targetValue}`);
  if (caption === monthDisplay.format(target)) return null;
  const displayed = days.map(value => parseDateValue(value ?? ""))
    .find(date => date && monthDisplay.format(date) === caption);
  if (!displayed) throw new Error(`Cannot determine displayed Calendar month: ${caption}`);
  const monthIndex = (date: Date) => date.getUTCFullYear() * 12 + date.getUTCMonth();
  return monthIndex(target) > monthIndex(displayed) ? "เดือนถัดไป" : "เดือนก่อน";
}
