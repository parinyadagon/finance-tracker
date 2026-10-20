import { z } from "zod";
import type { AccountSummaryResponse, TransactionDetailResponse, TransactionFilterOptionsResponse, UpdateTransactionRequest } from "@/lib/api/generated/ledger";
import { minorToBahtInput } from "@/features/accounts/client";
import { parseTransactionAmount, parseBangkokInput, toBangkokInput } from "@/features/transactions/model/transaction-form-values";

type HistoricalOption = { id: string; name: string; archived: boolean };
export type TransactionEditSnapshot = { transaction: TransactionDetailResponse; accounts: AccountSummaryResponse[]; options: TransactionFilterOptionsResponse };

export function editValues(transaction: TransactionDetailResponse): EditFormInput {
  const common = { amount: minorToBahtInput(transaction.amountMinor), occurredAt: toBangkokInput(new Date(transaction.occurredAt)), note: transaction.note ?? "" };
  switch (transaction.type) {
    case "income": return { ...common, type: "income", destinationAccountId: transaction.destinationAccountId ?? "", categoryId: transaction.categoryId ?? "" };
    case "expense": return { ...common, type: "expense", sourceAccountId: transaction.sourceAccountId ?? "", categoryId: transaction.categoryId ?? "" };
    case "transfer": return { ...common, type: "transfer", sourceAccountId: transaction.sourceAccountId ?? "", destinationAccountId: transaction.destinationAccountId ?? "" };
    default: return { ...common, type: "income", destinationAccountId: "", categoryId: "" };
  }
}

export function changeEditType(draft: EditFormInput, type: EditFormInput["type"]): EditFormInput {
  const common = { amount: draft.amount, occurredAt: draft.occurredAt, note: draft.note };
  const source = "sourceAccountId" in draft ? draft.sourceAccountId : "";
  const destination = "destinationAccountId" in draft ? draft.destinationAccountId : "";
  switch (type) {
    case "income": return { ...common, type, destinationAccountId: destination || source, categoryId: "" };
    case "expense": return { ...common, type, sourceAccountId: source || destination, categoryId: "" };
    case "transfer": return { ...common, type, sourceAccountId: source || destination, destinationAccountId: source ? destination : "" };
    default: { const exhaustive: never = type; return exhaustive; }
  }
}

export function editOptions(snapshot: TransactionEditSnapshot | undefined, type: EditFormInput["type"]) {
  if (!snapshot) return { accounts: [], categories: [] };
  const original = snapshot.transaction;
  const originals = [
    { id: original.sourceAccountId, name: original.sourceAccountName, archived: original.sourceAccountArchived },
    { id: original.destinationAccountId, name: original.destinationAccountName, archived: original.destinationAccountArchived },
  ];
  const accounts = snapshot.options.accounts.filter((option) => originals.some((old) => old.id === option.id)
    || (!option.archived && snapshot.accounts.some((account) => account.id === option.id)));
  const categories = snapshot.options.categories.filter((option) => type !== "transfer" && option.type === type && (!option.archived || option.id === original.categoryId));
  for (const old of originals) {
    if (old.id && !accounts.some((option) => option.id === old.id)) accounts.push({ id: old.id, name: old.name ?? "บัญชีเดิม", type: "cash", archived: old.archived });
  }
  if (type !== "transfer" && original.type === type && original.categoryId && !categories.some((option) => option.id === original.categoryId)) categories.push({ id: original.categoryId, name: original.categoryName ?? "หมวดเดิม", type, archived: original.categoryArchived });
  const labels = (options: HistoricalOption[]) => options.map((option) => ({ id: option.id, name: `${option.name}${option.archived ? " (เก็บถาวร — reference เดิม)" : ""}` }));
  return { accounts: labels(accounts), categories: labels(categories) };
}

const commonFields = {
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
};
const editDraftSchema = z.discriminatedUnion("type", [
  z.object({ ...commonFields, type: z.literal("income"), destinationAccountId: z.string(), categoryId: z.string() }),
  z.object({ ...commonFields, type: z.literal("expense"), sourceAccountId: z.string(), categoryId: z.string() }),
  z.object({ ...commonFields, type: z.literal("transfer"), sourceAccountId: z.string(), destinationAccountId: z.string() }),
]);

export function editFormSchema(snapshot?: TransactionEditSnapshot, now = () => new Date()) {
  return editDraftSchema.superRefine((values, ctx) => {
    const options = editOptions(snapshot, values.type);
    const roles = values.type === "income" ? ["destinationAccountId"] as const : values.type === "expense" ? ["sourceAccountId"] as const : ["sourceAccountId", "destinationAccountId"] as const;
    for (const role of roles) {
      const id = role === "sourceAccountId" && "sourceAccountId" in values ? values.sourceAccountId : "destinationAccountId" in values ? values.destinationAccountId : "";
      if (!options.accounts.some((option) => option.id === id)) ctx.addIssue({ code: "custom", path: [role], message: "กรุณาเลือกบัญชีที่ใช้งานหรือบัญชีเดิม" });
      const account = snapshot?.accounts.find((item) => item.id === id);
      if (account && toBangkokInput(new Date(values.occurredAt)).slice(0, 10) < account.trackingStartDate) ctx.addIssue({ code: "custom", path: ["occurredAt"], message: "วันและเวลาต้องไม่ก่อนวันที่เริ่มติดตามของบัญชี" });
    }
    if (values.type === "transfer") {
      if (values.sourceAccountId === values.destinationAccountId) ctx.addIssue({ code: "custom", path: ["destinationAccountId"], message: "บัญชีปลายทางต้องต่างจากบัญชีต้นทาง" });
    } else if (!options.categories.some((option) => option.id === values.categoryId)) ctx.addIssue({ code: "custom", path: ["categoryId"], message: "กรุณาเลือกหมวดให้ตรงประเภทและใช้งานอยู่หรือหมวดเดิม" });
    if (Date.parse(values.occurredAt) > now().getTime() + 5 * 60 * 1000) ctx.addIssue({ code: "custom", path: ["occurredAt"], message: "วันและเวลาต้องไม่ล่วงหน้าเกิน 5 นาที" });
  }).transform((values) => {
    const original = snapshot?.transaction.occurredAt;
    const common = { amountMinor: values.amount,
      occurredAt: original && toBangkokInput(new Date(original)) === toBangkokInput(new Date(values.occurredAt)) ? original : values.occurredAt,
      ...(values.note ? { note: values.note } : {}) };
    switch (values.type) {
      case "income": return { ...common, type: values.type, destinationAccountId: values.destinationAccountId, categoryId: values.categoryId };
      case "expense": return { ...common, type: values.type, sourceAccountId: values.sourceAccountId, categoryId: values.categoryId };
      case "transfer": return { ...common, type: values.type, sourceAccountId: values.sourceAccountId, destinationAccountId: values.destinationAccountId };
      default: { const exhaustive: never = values; return exhaustive; }
    }
  });
}

export type EditFormInput = z.input<typeof editDraftSchema>;
export type EditFormValues = z.output<ReturnType<typeof editFormSchema>>;

export function matchesEdit(values: Omit<UpdateTransactionRequest, "version">, transaction: TransactionDetailResponse) {
  return values.type === transaction.type && values.amountMinor === transaction.amountMinor
    && (values.sourceAccountId ?? null) === transaction.sourceAccountId
    && (values.destinationAccountId ?? null) === transaction.destinationAccountId
    && (values.categoryId ?? null) === transaction.categoryId && Date.parse(values.occurredAt) === Date.parse(transaction.occurredAt)
    && (values.note ?? "") === (transaction.note ?? "");
}

export function matchesDraft(draft: Partial<EditFormInput>, base: TransactionDetailResponse, latest: TransactionDetailResponse) {
  const parsed = editDraftSchema.safeParse(draft);
  if (!parsed.success) return false;
  const values = parsed.data;
  const common = { amountMinor: values.amount, note: values.note,
    occurredAt: draft.occurredAt === toBangkokInput(new Date(base.occurredAt)) ? base.occurredAt : values.occurredAt };
  switch (values.type) {
    case "income": return matchesEdit({ ...common, type: values.type, destinationAccountId: values.destinationAccountId, categoryId: values.categoryId }, latest);
    case "expense": return matchesEdit({ ...common, type: values.type, sourceAccountId: values.sourceAccountId, categoryId: values.categoryId }, latest);
    case "transfer": return matchesEdit({ ...common, type: values.type, sourceAccountId: values.sourceAccountId, destinationAccountId: values.destinationAccountId }, latest);
    default: { const exhaustive: never = values; return exhaustive; }
  }
}
