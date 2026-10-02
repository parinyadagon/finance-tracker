"use client";

import type { SubmitEventHandler } from "react";
import type { FieldErrors, UseFormRegisterReturn } from "react-hook-form";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import type { ExpenseViews } from "./api";
import type { ExpenseFormInput } from "./expense-schema";
import type { classifyIncomeFailure } from "./income-failure";
import { AccountBalances, RecentTransactions } from "./recent-transactions";
import { TransactionTypeNavigation } from "./transaction-type-navigation";

type ExpenseFormViewProps = {
  fields: { [Field in keyof ExpenseFormInput]: UseFormRegisterReturn<Field> };
  errors: FieldErrors<ExpenseFormInput>;
  views: ExpenseViews;
  options: Pick<ExpenseViews, "accounts" | "categories">;
  locked: boolean;
  pending: boolean;
  busy: boolean;
  hasIntent: boolean;
  failure?: ReturnType<typeof classifyIncomeFailure>;
  readFailure: boolean;
  notice?: string;
  onSubmit: SubmitEventHandler<HTMLFormElement>;
  onRetry: () => void;
  onReload: () => void;
  onTypeChange: (type: "income" | "expense") => void;
};

export function ExpenseFormView({ fields, errors, views, options, locked, pending, busy, hasIntent, failure, readFailure, notice, onSubmit, onRetry, onReload, onTypeChange }: ExpenseFormViewProps) {
  return <section className="mx-auto flex w-full max-w-2xl flex-col gap-4">
    <header><h1 className="text-page-title font-semibold">เพิ่มรายจ่าย</h1><p className="text-sm text-muted-foreground">บันทึกเงินที่จ่ายออกจากบัญชีการเงิน</p></header>
    <TransactionTypeNavigation type="expense" onTypeChange={onTypeChange}>
    {notice && <p role="status">{notice}</p>}
    <Card>
      <CardHeader><CardTitle>ข้อมูลรายจ่าย</CardTitle><CardDescription>เลือกบัญชีและหมวดที่ใช้งานอยู่</CardDescription></CardHeader>
      <CardContent className="flex flex-col gap-4">
        {!hasIntent && (views.accounts.length === 0 || views.categories.length === 0) && <Alert>
          <AlertTitle>{views.accounts.length === 0 ? "ไม่มีบัญชีที่ใช้งาน" : "ไม่มีหมวดรายจ่ายที่ใช้งาน"}</AlertTitle>
          <AlertDescription>กรุณาตรวจบัญชีและหมวดที่ใช้งานก่อนบันทึก
            {!readFailure && <Button type="button" variant="outline" disabled={busy} onClick={onReload}>โหลดตัวเลือกอีกครั้ง</Button>}
          </AlertDescription>
        </Alert>}
        <form noValidate onSubmit={onSubmit}>
          <FieldGroup>
            <Field data-invalid={Boolean(errors.sourceAccountId)} data-disabled={locked}>
              <FieldLabel htmlFor="expense-account">บัญชีต้นทาง</FieldLabel>
              <NativeSelect className="w-full" id="expense-account" disabled={locked} aria-invalid={Boolean(errors.sourceAccountId)} aria-describedby="expense-account-error" {...fields.sourceAccountId}>
                <NativeSelectOption value="">เลือกบัญชี</NativeSelectOption>
                {options.accounts.map((account) => <NativeSelectOption key={account.id} value={account.id}>{account.name}</NativeSelectOption>)}
              </NativeSelect>
              <FieldError id="expense-account-error" errors={[errors.sourceAccountId]} />
            </Field>
            <Field data-invalid={Boolean(errors.categoryId)} data-disabled={locked}>
              <FieldLabel htmlFor="expense-category">หมวดรายจ่าย</FieldLabel>
              <NativeSelect className="w-full" id="expense-category" disabled={locked} aria-invalid={Boolean(errors.categoryId)} aria-describedby="expense-category-error" {...fields.categoryId}>
                <NativeSelectOption value="">เลือกหมวดรายจ่าย</NativeSelectOption>
                {options.categories.map((category) => <NativeSelectOption key={category.id} value={category.id}>{category.name}</NativeSelectOption>)}
              </NativeSelect>
              <FieldError id="expense-category-error" errors={[errors.categoryId]} />
            </Field>
            <Field data-invalid={Boolean(errors.amount)} data-disabled={locked}>
              <FieldLabel htmlFor="expense-amount">จำนวนเงิน (บาท)</FieldLabel>
              <Input id="expense-amount" inputMode="decimal" disabled={locked} aria-invalid={Boolean(errors.amount)} aria-describedby="expense-amount-help expense-amount-error" {...fields.amount} />
              <FieldDescription id="expense-amount-help">฿0.01–฿999,999,999,999.99 ทศนิยมไม่เกิน 2 ตำแหน่ง</FieldDescription>
              <FieldError id="expense-amount-error" errors={[errors.amount]} />
            </Field>
            <Field data-invalid={Boolean(errors.occurredAt)} data-disabled={locked}>
              <FieldLabel htmlFor="expense-time">วันและเวลา (Asia/Bangkok)</FieldLabel>
              <Input id="expense-time" type="datetime-local" step="1" disabled={locked} aria-invalid={Boolean(errors.occurredAt)} aria-describedby="expense-time-help expense-time-error" {...fields.occurredAt} />
              <FieldDescription id="expense-time-help">ไม่ก่อนวันเริ่มติดตามของบัญชี และไม่ล่วงหน้าเกิน 5 นาที</FieldDescription>
              <FieldError id="expense-time-error" errors={[errors.occurredAt]} />
            </Field>
            <Field data-invalid={Boolean(errors.note)} data-disabled={locked}>
              <FieldLabel htmlFor="expense-note">หมายเหตุ (ไม่บังคับ)</FieldLabel>
              <Textarea id="expense-note" disabled={locked} aria-invalid={Boolean(errors.note)} aria-describedby="expense-note-help expense-note-error" {...fields.note} />
              <FieldDescription id="expense-note-help">ไม่เกิน 500 ตัวอักษร</FieldDescription>
              <FieldError id="expense-note-error" errors={[errors.note]} />
            </Field>
            {failure && <Alert variant="destructive"><AlertTitle>ตรวจผลการบันทึก</AlertTitle><AlertDescription>
              <p>{failure.message}</p>
              {failure.requestId && <p>รหัสอ้างอิง: {failure.requestId}</p>}
              {hasIntent && <div className="flex flex-wrap gap-2">
                <Button type="button" disabled={busy || pending} onClick={onRetry}>ตรวจผล / ลองอีกครั้ง</Button>
                <Button type="button" variant="outline" disabled={busy || pending} onClick={onReload}>ตรวจรายการล่าสุด</Button>
              </div>}
              {!hasIntent && !readFailure && views.accounts.length > 0 && views.categories.length > 0 && <Button type="button" variant="outline" disabled={busy} onClick={onReload}>โหลดตัวเลือกอีกครั้ง</Button>}
            </AlertDescription></Alert>}
            <Button type="submit" disabled={locked || views.accounts.length === 0 || views.categories.length === 0}>{pending && <Spinner aria-label="กำลังบันทึก" />}บันทึกรายจ่าย</Button>
          </FieldGroup>
        </form>
      </CardContent>
    </Card>
    {readFailure && <Alert variant="destructive"><AlertTitle>{notice ? "บันทึกสำเร็จ แต่โหลดรายการและยอดใหม่ไม่ได้" : "โหลดข้อมูลล่าสุดไม่ได้"}</AlertTitle><AlertDescription>
      <p>ข้อมูลด้านล่างอาจยังไม่เป็นปัจจุบัน กรุณาโหลดข้อมูลอีกครั้ง</p>
      <Button type="button" variant="outline" disabled={busy} onClick={onReload}>โหลดข้อมูลอีกครั้ง</Button>
    </AlertDescription></Alert>}
    <AccountBalances accounts={views.accounts} />
    <RecentTransactions transactions={views.recent} />
    </TransactionTypeNavigation>
  </section>;
}
