import { z } from "zod";
import type { AccountSummaryResponse } from "@/lib/api/generated/ledger";
import { parseSignedBalance } from "@/lib/money/signed-balance";
import { parseBangkokInput, toBangkokInput } from "@/features/transactions/model/transaction-form-values";

export const reasonSchema = z.string().transform((value) => value.trim().normalize("NFC")).refine(
  (value) => !value.includes("\0") && Array.from(value).length >= 1 && Array.from(value).length <= 500,
  "กรุณากรอกเหตุผล 1–500 ตัวอักษร",
);
export function reconciliationSchema(accounts: AccountSummaryResponse[], now: () => Date) {
  return z.object({
    accountId: z.string().refine((id) => accounts.some((account) => account.id === id), "กรุณาเลือกบัญชีที่ใช้งาน"),
    actualBalance: z.string().transform((value, context) => {
      const result = parseSignedBalance(value);
      if (result !== undefined) return result;
      context.addIssue({ code: "custom", message: "กรอกยอดเงินจริงในขอบเขตที่รองรับ ทศนิยมไม่เกิน 2 ตำแหน่ง" }); return z.NEVER;
    }),
    occurredAt: z.string().transform((value, context) => {
      const result = parseBangkokInput(value);
      if (result !== undefined) return result;
      context.addIssue({ code: "custom", message: "กรุณากรอกวันและเวลาที่ถูกต้อง" }); return z.NEVER;
    }),
    reason: reasonSchema,
  }).superRefine((values, context) => {
    const account = accounts.find((item) => item.id === values.accountId);
    if (account && toBangkokInput(new Date(values.occurredAt)).slice(0, 10) < account.trackingStartDate) context.addIssue({ code: "custom", path: ["occurredAt"], message: "วันและเวลาต้องไม่ก่อนวันที่เริ่มติดตามของบัญชี" });
    if (Date.parse(values.occurredAt) > now().getTime() + 300000) context.addIssue({ code: "custom", path: ["occurredAt"], message: "วันและเวลาต้องไม่ล่วงหน้าเกิน 5 นาที" });
  }).transform(({ actualBalance, ...values }) => ({ ...values, actualBalanceMinor: actualBalance }));
}
export type ReconciliationDraft = z.input<ReturnType<typeof reconciliationSchema>>;
export type ReconciliationValues = z.output<ReturnType<typeof reconciliationSchema>>;
