"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { createIncome, readIncomeViews, type IncomeViews } from "./api";
import { incomeFormSchema, toBangkokInput, type IncomeFormInput, type IncomeFormValues } from "./schema";
import { AccountBalances, RecentTransactions } from "./recent-transactions";
import { classifyIncomeFailure } from "./income-failure";
import { useIncomeIntent } from "./income-intent-provider";

const currentTime = () => new Date();
function blankValues(date: Date): IncomeFormInput {
  return { destinationAccountId: "", categoryId: "", amount: "", occurredAt: toBangkokInput(date), note: "" };
}
const serverFields = [["destinationAccountId", "destinationAccountId"], ["categoryId", "categoryId"], ["amountMinor", "amount"], ["occurredAt", "occurredAt"], ["note", "note"]] as const;
const fieldMessages: Record<keyof IncomeFormInput, string> = {
  destinationAccountId: "บัญชีปลายทางใช้ไม่ได้ กรุณาตรวจบัญชีที่ใช้งานอยู่",
  categoryId: "หมวดรายรับใช้ไม่ได้ กรุณาตรวจหมวดที่ใช้งานอยู่",
  amount: "จำนวนเงินไม่ถูกต้องหรือทำให้ยอดบัญชีเกินขอบเขตที่รองรับ",
  occurredAt: "วันและเวลาไม่ถูกต้อง ต้องไม่ก่อนวันเริ่มติดตามและไม่ล่วงหน้าเกิน 5 นาที",
  note: "หมายเหตุมีอักขระที่ไม่รองรับหรือยาวเกิน 500 ตัวอักษร",
};

export function IncomePageContent({ initialViews, initialNow, clock = currentTime, create = createIncome, read = readIncomeViews }: {
  initialViews: IncomeViews; initialNow: string; clock?: () => Date;
  create?: typeof createIncome; read?: () => Promise<IncomeViews>;
}) {
  const router = useRouter();
  const [views, setViews] = useState(initialViews);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const { state, start, retry, takeOutcome } = useIncomeIntent();
  const { intent } = state;
  const [rejection, setRejection] = useState<ReturnType<typeof classifyIncomeFailure>>();
  const failure = state.failure ?? rejection;
  const [readFailure, setReadFailure] = useState(false);
  const [focusTarget, setFocusTarget] = useState<{ field: keyof IncomeFormInput }>();
  const [notice, setNotice] = useState<string>();
  const { register, handleSubmit, getValues, reset, setError, setFocus, formState: { errors } } = useForm<IncomeFormInput, unknown, IncomeFormValues>({
    resolver: zodResolver(incomeFormSchema(views.accounts, views.categories, clock)),
    defaultValues: intent?.draft ?? (state.outcome?.kind === "rejected" ? state.outcome.draft : blankValues(new Date(initialNow))),
  });
  const locked = busy || state.pending || Boolean(intent);
  const options = intent?.options ?? views;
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

  async function submit(values: IncomeFormValues) {
    if (busyRef.current || intent) return;
    setRejection(undefined); setNotice(undefined); setFocusTarget(undefined);
    await start({ payload: values, draft: getValues(), options: { accounts: views.accounts, categories: views.categories } }, create);
  }

  useEffect(() => {
    let mounted = true;
    void Promise.resolve().then(() => {
      if (!mounted) return;
      const outcome = takeOutcome();
      if (!outcome) return;
      if (outcome.kind === "success") {
        reset(blankValues(clock())); setRejection(undefined); setNotice("บันทึกรายรับแล้ว"); router.refresh();
        void reloadViews();
      } else {
        reset(outcome.draft);
        const { failure } = outcome;
        setRejection(failure);
        if (failure.kind === "validation") {
          let first: keyof IncomeFormInput | undefined;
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
  }, [state.outcome, takeOutcome, clock, reset, setError, router, reloadViews]);

  return <section className="mx-auto flex w-full max-w-3xl flex-col gap-6">
    <header><h1 className="text-2xl font-semibold">เพิ่มรายรับ</h1><p className="text-sm text-muted-foreground">บันทึกเงินที่ได้รับเข้าบัญชีการเงิน</p></header>
    {notice && <p role="status">{notice}</p>}
    <Card>
      <CardHeader><CardTitle>ข้อมูลรายรับ</CardTitle><CardDescription>เลือกบัญชีและหมวดที่ใช้งานอยู่</CardDescription></CardHeader>
      <CardContent className="flex flex-col gap-4">
        {!intent && (views.accounts.length === 0 || views.categories.length === 0) && <Alert>
          <AlertTitle>{views.accounts.length === 0 ? "ไม่มีบัญชีที่ใช้งาน" : "ไม่มีหมวดรายรับที่ใช้งาน"}</AlertTitle>
          <AlertDescription>กรุณาตรวจบัญชีและหมวดที่ใช้งานก่อนบันทึก หรือโหลดตัวเลือกอีกครั้ง</AlertDescription>
        </Alert>}
        <form noValidate onSubmit={(event) => void handleSubmit(submit)(event)}>
          <FieldGroup>
            <Field data-invalid={Boolean(errors.destinationAccountId)} data-disabled={locked}>
              <FieldLabel htmlFor="income-account">บัญชีปลายทาง</FieldLabel>
              <NativeSelect className="w-full" id="income-account" disabled={locked} aria-invalid={Boolean(errors.destinationAccountId)} aria-describedby="income-account-error" {...register("destinationAccountId")}>
                <NativeSelectOption value="">เลือกบัญชี</NativeSelectOption>
                {options.accounts.map((account) => <NativeSelectOption key={account.id} value={account.id}>{account.name}</NativeSelectOption>)}
              </NativeSelect>
              <FieldError id="income-account-error" errors={[errors.destinationAccountId]} />
            </Field>
            <Field data-invalid={Boolean(errors.categoryId)} data-disabled={locked}>
              <FieldLabel htmlFor="income-category">หมวดรายรับ</FieldLabel>
              <NativeSelect className="w-full" id="income-category" disabled={locked} aria-invalid={Boolean(errors.categoryId)} aria-describedby="income-category-error" {...register("categoryId")}>
                <NativeSelectOption value="">เลือกหมวดรายรับ</NativeSelectOption>
                {options.categories.map((category) => <NativeSelectOption key={category.id} value={category.id}>{category.name}</NativeSelectOption>)}
              </NativeSelect>
              <FieldError id="income-category-error" errors={[errors.categoryId]} />
            </Field>
            <Field data-invalid={Boolean(errors.amount)} data-disabled={locked}>
              <FieldLabel htmlFor="income-amount">จำนวนเงิน (บาท)</FieldLabel>
              <Input id="income-amount" inputMode="decimal" disabled={locked} aria-invalid={Boolean(errors.amount)} aria-describedby="income-amount-help income-amount-error" {...register("amount")} />
              <FieldDescription id="income-amount-help">฿0.01–฿999,999,999,999.99 ทศนิยมไม่เกิน 2 ตำแหน่ง</FieldDescription>
              <FieldError id="income-amount-error" errors={[errors.amount]} />
            </Field>
            <Field data-invalid={Boolean(errors.occurredAt)} data-disabled={locked}>
              <FieldLabel htmlFor="income-time">วันและเวลา (Asia/Bangkok)</FieldLabel>
              <Input id="income-time" type="datetime-local" step="1" disabled={locked} aria-invalid={Boolean(errors.occurredAt)} aria-describedby="income-time-help income-time-error" {...register("occurredAt")} />
              <FieldDescription id="income-time-help">ไม่ก่อนวันเริ่มติดตามของบัญชี และไม่ล่วงหน้าเกิน 5 นาที</FieldDescription>
              <FieldError id="income-time-error" errors={[errors.occurredAt]} />
            </Field>
            <Field data-invalid={Boolean(errors.note)} data-disabled={locked}>
              <FieldLabel htmlFor="income-note">หมายเหตุ (ไม่บังคับ)</FieldLabel>
              <Textarea id="income-note" disabled={locked} aria-invalid={Boolean(errors.note)} aria-describedby="income-note-help income-note-error" {...register("note")} />
              <FieldDescription id="income-note-help">ไม่เกิน 500 ตัวอักษร</FieldDescription>
              <FieldError id="income-note-error" errors={[errors.note]} />
            </Field>
            {failure && <Alert variant="destructive"><AlertTitle>ตรวจผลการบันทึก</AlertTitle><AlertDescription>
              <p>{failure.message}</p>
              {failure.requestId && <p>รหัสอ้างอิง: {failure.requestId}</p>}
              {intent && <div className="flex flex-wrap gap-2">
                <Button type="button" disabled={busy || state.pending} onClick={() => void retry(create)}>ตรวจผล / ลองอีกครั้ง</Button>
                <Button type="button" variant="outline" disabled={busy || state.pending} onClick={() => void reloadViews()}>ตรวจรายการล่าสุด</Button>
              </div>}
            </AlertDescription></Alert>}
            <Button type="submit" disabled={locked || views.accounts.length === 0 || views.categories.length === 0}>{state.pending && <Spinner aria-label="กำลังบันทึก" />}บันทึกรายรับ</Button>
            {!intent && <Button type="button" variant="outline" disabled={busy} onClick={() => void reloadViews()}>โหลดตัวเลือกอีกครั้ง</Button>}
          </FieldGroup>
        </form>
      </CardContent>
    </Card>
    {readFailure && <Alert variant="destructive"><AlertTitle>{notice ? "บันทึกสำเร็จ แต่โหลดรายการและยอดใหม่ไม่ได้" : "โหลดข้อมูลล่าสุดไม่ได้"}</AlertTitle><AlertDescription>
      <p>ข้อมูลด้านล่างอาจยังไม่เป็นปัจจุบัน กรุณาโหลดข้อมูลอีกครั้ง</p>
      <Button type="button" variant="outline" disabled={busy} onClick={() => void reloadViews()}>โหลดข้อมูลอีกครั้ง</Button>
    </AlertDescription></Alert>}
    <AccountBalances accounts={views.accounts} />
    <RecentTransactions transactions={views.recent} />
  </section>;
}
