"use client";

import { toBangkokInput } from "@/features/transactions/model/transaction-form-values";
import { zodResolver } from "@hookform/resolvers/zod";
import { prepareFormOptions } from "@/features/transactions/model/form-preferences";
import { useRouter } from "next/navigation";
import { useTransactionViews } from "@/features/transactions/model/use-transaction-views";
import { useController, useForm } from "react-hook-form";
import { createTransfer, readTransferViews, type TransferViews } from "@/features/transactions/api/browser";
import { transferFormSchema, type TransferFormInput, type TransferFormValues } from "./transfer-schema";
import { useTransactionFormOrchestration } from "@/features/transactions/model/use-transaction-form-orchestration";
import { useTransferIntent } from "./transfer-intent-provider";
import { TransferFormView } from "./transfer-form-view";

const currentTime = () => new Date();
function blankValues(date: Date, accountId = ""): TransferFormInput {
  return { sourceAccountId: accountId, destinationAccountId: "", amount: "", occurredAt: toBangkokInput(date), note: "" };
}
const accountId = (payload: TransferFormValues) => payload.sourceAccountId;
const serverFields = [["sourceAccountId", "sourceAccountId"], ["destinationAccountId", "destinationAccountId"], ["amountMinor", "amount"], ["occurredAt", "occurredAt"], ["note", "note"]] as const;
const fieldMessages: Record<keyof TransferFormInput, string> = {
  sourceAccountId: "บัญชีต้นทางใช้ไม่ได้ กรุณาตรวจบัญชีที่ใช้งานอยู่",
  destinationAccountId: "บัญชีปลายทางใช้ไม่ได้ กรุณาตรวจบัญชีที่ใช้งานอยู่",
  amount: "จำนวนเงินไม่ถูกต้องหรือทำให้ยอดบัญชีเกินขอบเขตที่รองรับ",
  occurredAt: "วันและเวลาไม่ถูกต้อง ต้องไม่ก่อนวันเริ่มติดตามและไม่ล่วงหน้าเกิน 5 นาที",
  note: "หมายเหตุมีอักขระที่ไม่รองรับหรือยาวเกิน 500 ตัวอักษร",
};

type TransferPageContentProps = {
  initialViews: TransferViews; initialNow: string; clock?: () => Date;
  create?: typeof createTransfer; read?: () => Promise<TransferViews>;
};

export function TransferPageContent({ initialViews, initialNow, clock = currentTime, create = createTransfer, read = readTransferViews }: TransferPageContentProps) {
  const router = useRouter();
  const { state: admitted, reload } = useTransactionViews({ initialViews, read });
  const views: TransferViews = admitted.kind === "ready" ? admitted.value : { accounts: [], categories: [], recent: [] };
  const viewsStatus = admitted.kind === "failed" ? "error" : admitted.kind;
  const controller = useTransferIntent();
  const { state, start, retry } = controller;
  const intent = state.phase === "pending" || state.phase === "unresolved" ? state.intent : undefined;
  const outcome = state.phase === "settled" ? state.outcome : undefined;
  const prepared = { ...prepareFormOptions(views), categories: views.categories };
  const form = useForm<TransferFormInput, unknown, TransferFormValues>({
    resolver: zodResolver(transferFormSchema(views.accounts, clock)),
    defaultValues: intent?.draft ?? (outcome?.kind === "rejected" ? outcome.draft : blankValues(new Date(initialNow), prepared.lastAccountId)),
  });
  const { register, control, handleSubmit, getValues, formState: { errors } } = form;
  const accountField = useController({ name: "sourceAccountId", control }).field;
  const destinationField = useController({ name: "destinationAccountId", control }).field;
  const timeField = useController({ name: "occurredAt", control }).field;
  const { busy, locked, failure, readFailure, notice, reloadViews, prepareSubmit } = useTransactionFormOrchestration<TransferFormValues, TransferFormInput, TransferViews>({
    controller, views, reload, form, clock, blankValues, accountId,
    serverFields, fieldMessages, entryField: "amount", successNotice: "บันทึกการโอนเงินแล้ว", refresh: router.refresh,
  });
  const options = intent?.options ?? prepared;

  async function submit(values: TransferFormValues) {
    if (!prepareSubmit()) return;
    await start({ payload: values, draft: getValues(), options: { accounts: options.accounts, categories: options.categories } }, create);
  }

  return <TransferFormView
    fields={{
      sourceAccountId: accountField,
      destinationAccountId: destinationField,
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
