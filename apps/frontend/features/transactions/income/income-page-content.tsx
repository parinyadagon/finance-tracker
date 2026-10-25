"use client";

import { toBangkokInput } from "@/features/transactions/model/transaction-form-values";
import { zodResolver } from "@hookform/resolvers/zod";
import { prepareFormOptions } from "@/features/transactions/model/form-preferences";
import { useRouter } from "next/navigation";
import { useTransactionViews } from "@/features/transactions/model/use-transaction-views";
import { useController, useForm } from "react-hook-form";
import { createIncome, readIncomeViews, type IncomeViews } from "@/features/transactions/api/browser";
import { incomeFormSchema, type IncomeFormInput, type IncomeFormValues } from "./income-schema";
import { useTransactionFormOrchestration } from "@/features/transactions/model/use-transaction-form-orchestration";
import { useIncomeIntent } from "./income-intent-provider";
import { IncomeFormView } from "./income-form-view";

const currentTime = () => new Date();
function blankValues(date: Date, accountId = ""): IncomeFormInput {
  return { destinationAccountId: accountId, categoryId: "", amount: "", occurredAt: toBangkokInput(date), note: "" };
}
const accountId = (payload: IncomeFormValues) => payload.destinationAccountId;
const serverFields = [["destinationAccountId", "destinationAccountId"], ["categoryId", "categoryId"], ["amountMinor", "amount"], ["occurredAt", "occurredAt"], ["note", "note"]] as const;
const fieldMessages: Record<keyof IncomeFormInput, string> = {
  destinationAccountId: "บัญชีปลายทางใช้ไม่ได้ กรุณาตรวจบัญชีที่ใช้งานอยู่",
  categoryId: "หมวดรายรับใช้ไม่ได้ กรุณาตรวจหมวดที่ใช้งานอยู่",
  amount: "จำนวนเงินไม่ถูกต้องหรือทำให้ยอดบัญชีเกินขอบเขตที่รองรับ",
  occurredAt: "วันและเวลาไม่ถูกต้อง ต้องไม่ก่อนวันเริ่มติดตามและไม่ล่วงหน้าเกิน 5 นาที",
  note: "หมายเหตุมีอักขระที่ไม่รองรับหรือยาวเกิน 500 ตัวอักษร",
};

type IncomePageContentProps = {
  initialViews: IncomeViews; initialNow: string; clock?: () => Date;
  create?: typeof createIncome; read?: () => Promise<IncomeViews>;
};

export function IncomePageContent({ initialViews, initialNow, clock = currentTime, create = createIncome, read = readIncomeViews }: IncomePageContentProps) {
  const router = useRouter();
  const { state: admitted, reload } = useTransactionViews({ initialViews, read });
  const views: IncomeViews = admitted.kind === "ready" ? admitted.value : { accounts: [], categories: [], recent: [] };
  const viewsStatus = admitted.kind === "failed" ? "error" : admitted.kind;
  const controller = useIncomeIntent();
  const { state, start, retry } = controller;
  const intent = state.phase === "pending" || state.phase === "unresolved" ? state.intent : undefined;
  const outcome = state.phase === "settled" ? state.outcome : undefined;
  const prepared = prepareFormOptions(views);
  const form = useForm<IncomeFormInput, unknown, IncomeFormValues>({
    resolver: zodResolver(incomeFormSchema(views.accounts, views.categories, clock)),
    defaultValues: intent?.draft ?? (outcome?.kind === "rejected" ? outcome.draft : blankValues(new Date(initialNow), prepared.lastAccountId)),
  });
  const { register, control, handleSubmit, getValues, formState: { errors } } = form;
  const accountField = useController({ name: "destinationAccountId", control }).field;
  const categoryField = useController({ name: "categoryId", control }).field;
  const timeField = useController({ name: "occurredAt", control }).field;
  const { busy, locked, failure, readFailure, notice, reloadViews, prepareSubmit } = useTransactionFormOrchestration<IncomeFormValues, IncomeFormInput, IncomeViews>({
    controller, views, reload, form, clock, blankValues, accountId,
    serverFields, fieldMessages, entryField: "amount", successNotice: "บันทึกรายรับแล้ว", refresh: router.refresh,
  });
  const options = intent?.options ?? prepared;

  async function submit(values: IncomeFormValues) {
    if (!prepareSubmit()) return;
    await start({ payload: values, draft: getValues(), options: { accounts: options.accounts, categories: options.categories } }, create);
  }

  return <IncomeFormView
    fields={{
      destinationAccountId: accountField,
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
