export function parseTransactionAmount(value: string): string | undefined {
  const text = value.trim();
  if (!/^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,2})?$/.test(text)) return undefined;
  const [whole, fraction = ""] = text.replaceAll(",", "").split(".");
  const minor = BigInt(whole) * BigInt(100) + BigInt(fraction.padEnd(2, "0"));
  return minor >= BigInt(1) && minor <= BigInt("99999999999999") ? minor.toString() : undefined;
}

export function toBangkokInput(date: Date): string {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Bangkok", calendar: "gregory", numberingSystem: "latn", hourCycle: "h23",
    year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit",
  }).formatToParts(date).map(({ type, value }) => [type, value]));
  return `${parts.year.padStart(4, "0")}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}:${parts.second}`;
}

export function parseBangkokInput(value: string): string | undefined {
  if (!/^(?!0000)\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2})?$/.test(value)) return undefined;
  const normalized = value.length === 16 ? `${value}:00` : value;
  const wallTime = Date.parse(`${normalized}Z`);
  if (!Number.isFinite(wallTime)) return undefined;
  let date = new Date(wallTime);
  // Resolve the wall clock with the IANA zone, including historical offsets.
  for (let step = 0; step < 2; step++) {
    const [year, month, day, hour, minute, second] = toBangkokInput(date).split(/\D/).map(Number);
    const projected = new Date(0);
    projected.setUTCFullYear(year, month - 1, day);
    projected.setUTCHours(hour, minute, second, 0);
    date = new Date(date.getTime() - (projected.getTime() - wallTime));
  }
  if (!Number.isFinite(date.getTime()) || toBangkokInput(date) !== normalized) return undefined;
  return date.toISOString();
}
