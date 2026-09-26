const grouping = new Intl.NumberFormat("th-TH", { numberingSystem: "latn" });

export function formatMinorBaht(minor: string): string {
  const amount = BigInt(minor);
  const magnitude = amount < BigInt(0) ? -amount : amount;
  const whole = grouping.format(magnitude / BigInt(100));
  const fraction = (magnitude % BigInt(100)).toString().padStart(2, "0");
  return `${amount < BigInt(0) ? "−" : ""}฿${whole}.${fraction}`;
}

export function minorToBahtInput(minor: string): string {
  const amount = BigInt(minor);
  const magnitude = amount < BigInt(0) ? -amount : amount;
  return `${amount < BigInt(0) ? "-" : ""}${magnitude / BigInt(100)}.${(magnitude % BigInt(100)).toString().padStart(2, "0")}`;
}

export function formatLocalDate(value: string): string {
  const [year, month, day] = value.split("-");
  return `${day}/${month}/${year}`;
}

const bangkokInstant = new Intl.DateTimeFormat("en-GB", {
  calendar: "gregory", numberingSystem: "latn", timeZone: "Asia/Bangkok",
  year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});

export function formatBangkokInstant(value: string): string {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(value)) {
    throw new RangeError("Expected an ISO instant with a timezone offset");
  }
  const instant = new Date(value);
  if (Number.isNaN(instant.getTime())) throw new RangeError("Invalid instant");
  const parts = Object.fromEntries(bangkokInstant.formatToParts(instant).map(({ type, value: part }) => [type, part]));
  return `${parts.day}/${parts.month}/${parts.year} ${parts.hour}:${parts.minute}`;
}
