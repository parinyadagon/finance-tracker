"use client";

import { toBangkokInput } from "@/features/transactions/model/transaction-form-values";
import { zodResolver } from "@hookform/resolvers/zod";
import { prepareFormOptions } from "@/features/transactions/model/form-preferences";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { useController, useForm } from "react-hook-form";
import { createExpense, readExpenseViews, type ExpenseViews } from "@/features/transactions/api/browser";
import { expenseFormSchema, type ExpenseFormInput, type ExpenseFormValues } from "./expense-schema";
import type { TerminalTransactionFailure } from "@/features/transactions/model/transaction-failure";
import { useExpenseIntent } from "./expense-intent-provider";
import { ExpenseFormView } from "./expense-form-view";

const currentTime = () => new Date();
function blankValues(date: Date, accountId = ""): ExpenseFormInput {
  return { sourceAccountId: accountId, categoryId: "", amount: "", occurredAt: toBangkokInput(date), note: "" };
}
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

type ExpenseFocusTarget = { field: keyof ExpenseFormInput };

export function ExpensePageContent({ initialViews, initialNow, clock = currentTime, create = createExpense, read = readExpenseViews }: ExpensePageContentProps) {
  const router = useRouter();
  const [views, setViews] = useState(initialViews);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const { state, start, retry, takeOutcome } = useExpenseIntent();
  const intent = state.phase === "pending" || state.phase === "unresolved" ? state.intent : undefined;
  const outcome = state.phase === "settled" ? state.outcome : undefined;
  const [rejection, setRejection] = useState<TerminalTransactionFailure>();
  const failure = state.phase === "unresolved" ? state.failure : rejection;
  const [readFailure, setReadFailure] = useState(false);
  const [focusTarget, setFocusTarget] = useState<ExpenseFocusTarget>();
  const [notice, setNotice] = useState<string>();
  const prepared = prepareFormOptions(views);
  const { register, control, handleSubmit, getValues, reset, setError, setFocus, formState: { errors } } = useForm<ExpenseFormInput, unknown, ExpenseFormValues>({
    resolver: zodResolver(expenseFormSchema(views.accounts, views.categories, clock)),
    defaultValues: intent?.draft ?? (outcome?.kind === "rejected" ? outcome.draft : blankValues(new Date(initialNow), prepared.lastAccountId)),
  });
  const accountField = useController({ name: "sourceAccountId", control }).field;
  const categoryField = useController({ name: "categoryId", control }).field;
  const timeField = useController({ name: "occurredAt", control }).field;
  const locked = busy || Boolean(intent);
  const options = intent?.options ?? prepared;
  const entered = useRef(false);
  useEffect(() => {
    if (entered.current) return;
    entered.current = true;
    if (!locked && !outcome) setFocus("amount");
  }, [locked, outcome, setFocus]);
  useEffect(() => {
    if (!locked && focusTarget) setFocus(focusTarget.field);
  }, [locked, focusTarget, setFocus]);
  const refreshViews = useCallback(async () => {
    setReadFailure(false);
    try { setViews(await read()); }
    catch { setReadFailure(true); }
  }, [read]);

  const reloadViews = useCallback(async () => {
    if (busyRef.current) return;
    busyRef.current = true; setBusy(true);
    try { await refreshViews(); }
    finally { busyRef.current = false; setBusy(false); }
  }, [refreshViews]);

  async function submit(values: ExpenseFormValues) {
    if (busyRef.current || intent) return;
    setRejection(undefined); setNotice(undefined); setFocusTarget(undefined);
    await start({ payload: values, draft: getValues(), options: { accounts: options.accounts, categories: options.categories } }, create);
  }

  useEffect(() => {
    let mounted = true;
    void Promise.resolve().then(() => {
      if (!mounted) return;
      const outcome = takeOutcome();
      if (!outcome) return;
      if (outcome.kind === "success") {
        reset(blankValues(clock(), views.accounts.some((account) => account.id === outcome.payload.sourceAccountId) ? outcome.payload.sourceAccountId : "")); setRejection(undefined); setNotice("บันทึกรายจ่ายแล้ว"); router.refresh();
        void reloadViews();
      } else {
        reset(outcome.draft);
        const { failure } = outcome;
        setRejection(failure);
        if (failure.kind === "validation") {
          let first: keyof ExpenseFormInput | undefined;
          for (const [serverField, formField] of serverFields) {
            if (!failure.fieldErrors[serverField]?.length) continue;
            first ??= formField;
            setError(formField, { type: "server", message: fieldMessages[formField] });
          }
          if (first) setFocusTarget({ field: first });
        }
      }
    });
    return () => { mounted = false; };
  }, [outcome, takeOutcome, clock, reset, setError, router, reloadViews, views.accounts]);

  return <ExpenseFormView
    fields={{
      sourceAccountId: accountField,
      categoryId: categoryField,
      amount: register("amount"),
      occurredAt: timeField,
      note: register("note"),
    }}
    errors={errors} views={views} options={options}
    locked={locked} pending={state.phase === "pending"} busy={busy} hasIntent={Boolean(intent)}
    failure={failure} readFailure={readFailure} notice={notice}
    onSubmit={(event) => void handleSubmit(submit)(event)}
    onRetry={() => void retry(create)}
    onReload={() => void reloadViews()}
    onTypeChange={(type) => router.push(type === "expense" ? "/transactions/new?type=expense" : "/transactions/new")}
  />;
}
