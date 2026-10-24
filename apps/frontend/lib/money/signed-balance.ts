const maxPositive = BigInt("9223372036854775807");
const maxNegativeMagnitude = BigInt("9223372036854775808");

export function parseSignedBalance(value: string): string | undefined {
  const trimmed = value.trim();
  if (!/^-?(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,2})?$/.test(trimmed)) return undefined;
  const normalized = trimmed.replaceAll(",", "");
  const negative = normalized.startsWith("-");
  const [whole, fraction = ""] = (negative ? normalized.slice(1) : normalized).split(".");
  const magnitude = BigInt(whole) * BigInt(100) + BigInt(fraction.padEnd(2, "0") || "0");
  if (magnitude > (negative ? maxNegativeMagnitude : maxPositive)) return undefined;
  return (negative ? -magnitude : magnitude).toString();
}
