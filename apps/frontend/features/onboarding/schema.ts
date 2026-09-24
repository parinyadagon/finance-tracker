import { z } from "zod";

const maxPositive = BigInt("9223372036854775807");
const maxNegativeMagnitude = BigInt("9223372036854775808");

export function parseOpeningBalance(value: string): string | undefined {
  const trimmed = value.trim();
  if (!/^-?(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,2})?$/.test(trimmed)) {
    return undefined;
  }
  const normalized = trimmed.replaceAll(",", "");
  const negative = normalized.startsWith("-");
  const [whole, fraction = ""] = (negative ? normalized.slice(1) : normalized).split(".");
  const magnitude = BigInt(whole) * BigInt(100) + BigInt(fraction.padEnd(2, "0") || "0");
  if (magnitude > (negative ? maxNegativeMagnitude : maxPositive)) {
    return undefined;
  }
  return (negative ? -magnitude : magnitude).toString();
}

function validLocalDate(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year < 1 || month < 1 || month > 12 || day < 1) return false;
  const candidate = new Date(Date.UTC(year, month - 1, day));
  candidate.setUTCFullYear(year);
  return candidate.getUTCFullYear() === year && candidate.getUTCMonth() === month - 1 && candidate.getUTCDate() === day;
}

export const onboardingFormSchema = z.object({
  name: z.string().transform((value) => value.trim().normalize("NFC")).pipe(
    z.string().refine((value) => !value.includes("\0") && Array.from(value).length >= 1 && Array.from(value).length <= 80, "ชื่อบัญชีต้องมี 1–80 ตัวอักษร"),
  ),
  type: z.enum(["cash", "bank", "e_wallet"], { error: "กรุณาเลือกประเภทบัญชี" }),
  openingBalance: z.string().transform((value, context) => {
    const minor = parseOpeningBalance(value);
    if (minor === undefined) {
      context.addIssue({ code: "custom", message: "กรุณากรอกยอดตั้งต้นเป็นจำนวนเงินบาทไม่เกิน 2 ตำแหน่ง" });
      return z.NEVER;
    }
    return minor;
  }),
  trackingStartDate: z.string().refine(validLocalDate, "กรุณากรอกวันที่รูปแบบ YYYY-MM-DD ที่ถูกต้อง"),
}).transform(({ openingBalance, ...rest }) => ({ ...rest, openingBalanceMinor: openingBalance }));

export type OnboardingFormInput = z.input<typeof onboardingFormSchema>;
export type OnboardingFormValues = z.output<typeof onboardingFormSchema>;
