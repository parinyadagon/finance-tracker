import { z } from "zod";
import type { AccountSummaryResponse } from "@/lib/api/generated/ledger";

import { parseTransactionAmount, toBangkokInput, parseBangkokInput } from "@/features/transactions/model/transaction-form-values";

export function transferFormSchema(accounts: AccountSummaryResponse[], now = () => new Date()) {
  return z.object({
    sourceAccountId: z.string().refine((id) => accounts.some((account) => account.id === id), "กรุณาเลือกบัญชีที่ใช้งาน"),
    destinationAccountId: z.string().refine((id) => accounts.some((account) => account.id === id), "กรุณาเลือกบัญชีปลายทางที่ใช้งาน"),
    amount: z.string().transform((value, context) => {
      const minor = parseTransactionAmount(value);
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
    if (values.sourceAccountId === values.destinationAccountId) context.addIssue({ code: "custom", path: ["destinationAccountId"], message: "บัญชีปลายทางต้องต่างจากบัญชีต้นทาง" });
    const selected = accounts.filter((account) => account.id === values.sourceAccountId || account.id === values.destinationAccountId);
    const instant = Date.parse(values.occurredAt);
    if (selected.some((account) => toBangkokInput(new Date(values.occurredAt)).slice(0, 10) < account.trackingStartDate)) {
      context.addIssue({ code: "custom", path: ["occurredAt"], message: "วันและเวลาต้องไม่ก่อนวันที่เริ่มติดตามของบัญชี" });
    }
    if (instant > now().getTime() + 5 * 60 * 1000) {
      context.addIssue({ code: "custom", path: ["occurredAt"], message: "วันและเวลาต้องไม่ล่วงหน้าเกิน 5 นาที" });
    }
  }).transform(({ amount, note, ...rest }) => ({ ...rest, amountMinor: amount, ...(note ? { note } : {}) }));
}

export type TransferFormInput = z.input<ReturnType<typeof transferFormSchema>>;
export type TransferFormValues = z.output<ReturnType<typeof transferFormSchema>>;
