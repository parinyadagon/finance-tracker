import { z } from "zod";
import { parseSignedBalance } from "@/lib/money/signed-balance";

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

export const accountFormSchema = z.object({
  name: z.string().transform((value) => value.trim().normalize("NFC")).pipe(
    z.string().refine((value) => !value.includes("\0") && Array.from(value).length >= 1 && Array.from(value).length <= 80, "ชื่อบัญชีต้องมี 1–80 ตัวอักษร"),
  ),
  type: z.union([z.literal(""), z.enum(["cash", "bank", "e_wallet"])]).pipe(z.enum(["cash", "bank", "e_wallet"], { error: "กรุณาเลือกประเภทบัญชี" })),
  openingBalance: z.string().transform((value, context) => {
    const minor = parseSignedBalance(value);
    if (minor === undefined) {
      context.addIssue({ code: "custom", message: "กรุณากรอกยอดตั้งต้นเป็นจำนวนเงินบาทไม่เกิน 2 ตำแหน่ง" });
      return z.NEVER;
    }
    return minor;
  }),
  trackingStartDate: z.string().refine(validLocalDate, "กรุณากรอกวันที่รูปแบบ YYYY-MM-DD ที่ถูกต้อง"),
}).transform(({ openingBalance, ...rest }) => ({ ...rest, openingBalanceMinor: openingBalance }));

export type AccountFormInput = z.input<typeof accountFormSchema>;
export type AccountFormValues = z.output<typeof accountFormSchema>;
