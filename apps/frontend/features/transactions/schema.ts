import { z } from "zod";
import type { AccountSummaryResponse, IncomeCategoryResponse } from "@/lib/api/generated/ledger";

export function parseIncomeAmount(value: string): string | undefined {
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

export function incomeFormSchema(accounts: AccountSummaryResponse[], categories: IncomeCategoryResponse[], now = () => new Date()) {
  return z.object({
    destinationAccountId: z.string().refine((id) => accounts.some((account) => account.id === id), "กรุณาเลือกบัญชีที่ใช้งาน"),
    categoryId: z.string().refine((id) => categories.some((category) => category.id === id), "กรุณาเลือกหมวดรายรับที่ใช้งาน"),
    amount: z.string().transform((value, context) => {
      const minor = parseIncomeAmount(value);
      if (minor !== undefined) return minor;
      context.addIssue({ code: "custom", message: "กรอกจำนวนเงิน ฿0.01–฿999,999,999,999.99 ไม่เกิน 2 ตำแหน่ง" });
      return z.NEVER;
    }),
    occurredAt: z.string().transform((value, context) => {
      const instant = parseBangkokInput(value);
      if (instant !== undefined) return instant;
      context.addIssue({ code: "custom", message: "กรุณากรอกวันและเวลาที่ถูกต้อง" });
      return z.NEVER;
    }),
    note: z.string().transform((value) => value.trim().normalize("NFC")).refine(
      (value) => !value.includes("\0") && Array.from(value).length <= 500, "หมายเหตุมีอักขระที่ไม่รองรับหรือยาวเกิน 500 ตัวอักษร",
    ),
  }).superRefine((values, context) => {
    const account = accounts.find((account) => account.id === values.destinationAccountId);
    const instant = Date.parse(values.occurredAt);
    if (account && toBangkokInput(new Date(values.occurredAt)).slice(0, 10) < account.trackingStartDate) {
      context.addIssue({ code: "custom", path: ["occurredAt"], message: "วันและเวลาต้องไม่ก่อนวันที่เริ่มติดตามของบัญชี" });
    }
    if (instant > now().getTime() + 5 * 60 * 1000) {
      context.addIssue({ code: "custom", path: ["occurredAt"], message: "วันและเวลาต้องไม่ล่วงหน้าเกิน 5 นาที" });
    }
  }).transform(({ amount, note, ...rest }) => ({ ...rest, amountMinor: amount, ...(note ? { note } : {}) }));
}

export type IncomeFormInput = z.input<ReturnType<typeof incomeFormSchema>>;
export type IncomeFormValues = z.output<ReturnType<typeof incomeFormSchema>>;
