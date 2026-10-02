// Calendar values are civil dates, never instants in the user's timezone.
export function parseDateValue(value: string): Date | undefined {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return;
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(0);
  date.setUTCFullYear(year, month - 1, day);
  date.setUTCHours(12, 0, 0, 0);
  if (year < 1 || year > 9999 || date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return;
  return date;
}

export function toDateValue(date: Date): string {
  return `${String(date.getUTCFullYear()).padStart(4, "0")}-${String(date.getUTCMonth() + 1).padStart(2, "0")}-${String(date.getUTCDate()).padStart(2, "0")}`;
}

export function bangkokToday(): Date {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok", calendar: "gregory", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date());
  const part = (type: string) => parts.find((item) => item.type === type)!.value;
  return parseDateValue(`${part("year")}-${part("month")}-${part("day")}`)!;
}

export const dateDisplay = new Intl.DateTimeFormat("th-TH", { calendar: "gregory", numberingSystem: "latn", timeZone: "UTC", day: "numeric", month: "long", year: "numeric" });
export const monthDisplay = new Intl.DateTimeFormat("th-TH", { calendar: "gregory", numberingSystem: "latn", timeZone: "UTC", month: "long", year: "numeric" });

export function splitDateTime(value: string) {
  const [date = "", time = ""] = value.split("T");
  return { date, time };
}

export function joinDateTime(date: string, time: string) {
  return date || time ? `${date}T${time}` : "";
}
