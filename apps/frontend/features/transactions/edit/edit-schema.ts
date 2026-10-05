import { z } from "zod";
import type { AccountSummaryResponse, TransactionDetailResponse, TransactionFilterOptionsResponse, UpdateTransactionRequest } from "@/lib/api/generated/ledger";
import { minorToBahtInput } from "@/features/accounts/client";
import { parseTransactionAmount, parseBangkokInput, toBangkokInput } from "@/features/transactions/model/transaction-form-values";

export type TransactionEditSnapshot = { transaction: TransactionDetailResponse; accounts: AccountSummaryResponse[]; options: TransactionFilterOptionsResponse };

export function editValues(transaction: TransactionDetailResponse) {
  return { type: transaction.type as "income" | "expense", accountId: transaction.sourceAccountId ?? transaction.destinationAccountId ?? "",
    categoryId: transaction.categoryId ?? "", amount: minorToBahtInput(transaction.amountMinor),
    occurredAt: toBangkokInput(new Date(transaction.occurredAt)), note: transaction.note ?? "" };
}

export function editOptions(snapshot: TransactionEditSnapshot | undefined, type: "income" | "expense") {
  if (!snapshot) return { accounts: [], categories: [] };
  const original = snapshot.transaction;
  const oldAccount = original.sourceAccountId ?? original.destinationAccountId;
  const accounts = snapshot.options.accounts.filter((option) => option.id === oldAccount || (!option.archived && snapshot.accounts.some((account) => account.id === option.id)));
  const categories = snapshot.options.categories.filter((option) => option.type === type && (!option.archived || option.id === original.categoryId));
  // Historical labels remain visible if reference reads change during the read.
  if (oldAccount && !accounts.some((option) => option.id === oldAccount)) accounts.push({ id: oldAccount, name: original.sourceAccountName ?? original.destinationAccountName ?? "บัญชีเดิม", type: "cash", archived: original.sourceAccountArchived || original.destinationAccountArchived });
  if (original.type === type && original.categoryId && !categories.some((option) => option.id === original.categoryId)) categories.push({ id: original.categoryId, name: original.categoryName ?? "หมวดเดิม", type, archived: original.categoryArchived });
  const labels = (options: typeof accounts) => options.map((option) => ({ id: option.id, name: `${option.name}${option.archived ? " (เก็บถาวร — reference เดิม)" : ""}` }));
  return { accounts: labels(accounts), categories: labels(categories) };
}

export function editFormSchema(snapshot?: TransactionEditSnapshot, now = () => new Date()) {
  return z.object({
    type: z.enum(["income", "expense"]), accountId: z.string(), categoryId: z.string(),
    amount: z.string().transform((value, ctx) => {
      const result = parseTransactionAmount(value);
      if (result !== undefined) return result;
      ctx.addIssue({ code: "custom", message: "กรอกจำนวนเงิน ฿0.01–฿999,999,999,999.99 ไม่เกิน 2 ตำแหน่ง" }); return z.NEVER;
    }),
    occurredAt: z.string().transform((value, ctx) => {
      const result = parseBangkokInput(value);
      if (result !== undefined) return result;
      ctx.addIssue({ code: "custom", message: "กรุณากรอกวันและเวลาที่ถูกต้อง" }); return z.NEVER;
    }),
    note: z.string().transform((value) => value.trim().normalize("NFC")).refine((value) => !value.includes("\0") && Array.from(value).length <= 500, "หมายเหตุมีอักขระที่ไม่รองรับหรือยาวเกิน 500 ตัวอักษร"),
  }).superRefine((values, ctx) => {
    const options = editOptions(snapshot, values.type);
    if (!options.accounts.some((option) => option.id === values.accountId)) ctx.addIssue({ code: "custom", path: ["accountId"], message: "กรุณาเลือกบัญชีที่ใช้งานหรือบัญชีเดิม" });
    if (!options.categories.some((option) => option.id === values.categoryId)) ctx.addIssue({ code: "custom", path: ["categoryId"], message: "กรุณาเลือกหมวดให้ตรงประเภทและใช้งานอยู่หรือหมวดเดิม" });
    const account = snapshot?.accounts.find((item) => item.id === values.accountId);
    if (account && toBangkokInput(new Date(values.occurredAt)).slice(0, 10) < account.trackingStartDate) ctx.addIssue({ code: "custom", path: ["occurredAt"], message: "วันและเวลาต้องไม่ก่อนวันที่เริ่มติดตามของบัญชี" });
    if (Date.parse(values.occurredAt) > now().getTime() + 5 * 60 * 1000) ctx.addIssue({ code: "custom", path: ["occurredAt"], message: "วันและเวลาต้องไม่ล่วงหน้าเกิน 5 นาที" });
  }).transform(({ type, accountId, categoryId, amount, occurredAt, note }) => {
    const original = snapshot?.transaction.occurredAt;
    return { type, ...(type === "expense" ? { sourceAccountId: accountId } : { destinationAccountId: accountId }), categoryId, amountMinor: amount,
      // Keep original sub-second precision when the wall-clock field is unchanged.
      occurredAt: original && toBangkokInput(new Date(original)) === toBangkokInput(new Date(occurredAt)) ? original : occurredAt,
      ...(note ? { note } : {}) };
  });
}

export type EditFormInput = z.input<ReturnType<typeof editFormSchema>>;
export type EditFormValues = z.output<ReturnType<typeof editFormSchema>>;

export function matchesEdit(values: Omit<UpdateTransactionRequest, "version">, transaction: TransactionDetailResponse) {
  return values.type === transaction.type && values.amountMinor === transaction.amountMinor
    && (values.sourceAccountId ?? null) === transaction.sourceAccountId
    && (values.destinationAccountId ?? null) === transaction.destinationAccountId
    && values.categoryId === transaction.categoryId && Date.parse(values.occurredAt) === Date.parse(transaction.occurredAt)
    && (values.note ?? "") === (transaction.note ?? "");
}

export function matchesDraft(draft: Partial<EditFormInput>, base: TransactionDetailResponse, latest: TransactionDetailResponse) {
  if (!draft.type || !draft.accountId || !draft.categoryId || !draft.amount || !draft.occurredAt) return false;
  const instant = parseBangkokInput(draft.occurredAt);
  return matchesEdit({ type: draft.type, ...(draft.type === "income" ? { destinationAccountId: draft.accountId } : { sourceAccountId: draft.accountId }),
    categoryId: draft.categoryId, amountMinor: parseTransactionAmount(draft.amount) ?? "", note: draft.note?.trim().normalize("NFC"),
    occurredAt: draft.occurredAt === toBangkokInput(new Date(base.occurredAt)) ? base.occurredAt : instant ?? "" }, latest);
}
