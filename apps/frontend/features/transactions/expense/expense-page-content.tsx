"use client";

import { toBangkokInput } from "@/features/transactions/model/transaction-form-values";
import { zodResolver } from "@hookform/resolvers/zod";
import { prepareFormOptions } from "@/features/transactions/model/form-preferences";
import { useRouter } from "next/navigation";
import { useTransactionViews } from "@/features/transactions/model/use-transaction-views";
import { useController, useForm } from "react-hook-form";
import { createExpense, readExpenseViews, type ExpenseViews } from "@/features/transactions/api/browser";
import { expenseFormSchema, type ExpenseFormInput, type ExpenseFormValues } from "./expense-schema";
import { useTransactionFormOrchestration } from "@/features/transactions/model/use-transaction-form-orchestration";
import { useExpenseIntent } from "./expense-intent-provider";
import { ExpenseFormView } from "./expense-form-view";

const currentTime = () => new Date();
function blankValues(date: Date, accountId = ""): ExpenseFormInput {
  return { sourceAccountId: accountId, categoryId: "", amount: "", occurredAt: toBangkokInput(date), note: "" };
}
const accountId = (payload: ExpenseFormValues) => payload.sourceAccountId;
const serverFields = [["sourceAccountId", "sourceAccountId"], ["categoryId", "categoryId"], ["amountMinor", "amount"], ["occurredAt", "occurredAt"], ["note", "note"]] as const;
const fieldMessages: Record<keyof ExpenseFormInput, string> = {
  sourceAccountId: "บัญชีต้นทางใช้ไม่ได้ กรุณาตรวจบัญชีที่ใช้งานอยู่",
  categoryId: "หมวดรายจ่ายใช้ไม่ได้ กรุณาตรวจหมวดที่ใช้งานอยู่",
  amount: "จำนวนเงินไม่ถูกต้องหรือทำให้ยอดบัญชีเกินขอบเขตที่รองรับ",
  occurredAt: "วันและเวลาไม่ถูกต้อง ต้องไม่ก่อนวันเริ่มติดตามและไม่ล่วงหน้าเกิน 5 นาที",
  note: "หมายเหตุมีอักขระที่ไม่รองรับหรือยาวเกิน 500 ตัวอักษร",
};

type ExpensePageContentProps = {
  initialViews: ExpenseViews; initialNow: string; clock?: () => Date;
  create?: typeof createExpense; read?: () => Promise<ExpenseViews>;
};

export function ExpensePageContent({ initialViews, initialNow, clock = currentTime, create = createExpense, read = readExpenseViews }: ExpensePageContentProps) {
  const router = useRouter();
  const { state: admitted, reload } = useTransactionViews({ initialViews, read });
  const views: ExpenseViews = admitted.kind === "ready" ? admitted.value : { accounts: [], categories: [], recent: [] };
  const viewsStatus = admitted.kind === "failed" ? "error" : admitted.kind;
  const controller = useExpenseIntent();
  const { state, start, retry } = controller;
  const intent = state.phase === "pending" || state.phase === "unresolved" ? state.intent : undefined;
  const outcome = state.phase === "settled" ? state.outcome : undefined;
  const prepared = prepareFormOptions(views);
  const form = useForm<ExpenseFormInput, unknown, ExpenseFormValues>({
    resolver: zodResolver(expenseFormSchema(views.accounts, views.categories, clock)),
    defaultValues: intent?.draft ?? (outcome?.kind === "rejected" ? outcome.draft : blankValues(new Date(initialNow), prepared.lastAccountId)),
  });
  const { register, control, handleSubmit, getValues, formState: { errors } } = form;
  const accountField = useController({ name: "sourceAccountId", control }).field;
  const categoryField = useController({ name: "categoryId", control }).field;
  const timeField = useController({ name: "occurredAt", control }).field;
  const { busy, locked, failure, readFailure, notice, reloadViews, prepareSubmit } = useTransactionFormOrchestration<ExpenseFormValues, ExpenseFormInput, ExpenseViews>({
    controller, views, reload, form, clock, blankValues, accountId,
    serverFields, fieldMessages, entryField: "amount", successNotice: "บันทึกรายจ่ายแล้ว", refresh: router.refresh,
  });
  const options = intent?.options ?? prepared;

  async function submit(values: ExpenseFormValues) {
    if (!prepareSubmit()) return;
    await start({ payload: values, draft: getValues(), options: { accounts: options.accounts, categories: options.categories } }, create);
  }

  return <ExpenseFormView
    fields={{
      sourceAccountId: accountField,
      categoryId: categoryField,
      amount: register("amount"),
      occurredAt: timeField,
      note: register("note"),
    }}
    errors={errors} views={views} viewsStatus={viewsStatus} options={options}
    locked={locked} pending={state.phase === "pending"} busy={busy} hasIntent={Boolean(intent)}
    failure={failure} readFailure={readFailure || viewsStatus === "error"} notice={notice}
    onSubmit={(event) => void handleSubmit(submit)(event)}
    onRetry={() => void retry(create)}
    onReload={() => void reloadViews()}
    onTypeChange={(type) => router.push(type === "income" ? "/transactions/new" : `/transactions/new?type=${type}`)}
  />;
}
