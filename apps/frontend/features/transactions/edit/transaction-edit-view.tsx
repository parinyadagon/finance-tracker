"use client";

import Link from "next/link";
import type { Ref, SubmitEventHandler } from "react";
import type { ControllerRenderProps, FieldErrors, UseFormRegisterReturn } from "react-hook-form";
import type { PresentedAPIError } from "@/lib/api/error-presenter";
import type { EditFormInput, TransactionEditSnapshot } from "./edit-schema";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { OptionSelect } from "@/components/ui/option-select";
import { DateTimePicker } from "@/components/ui/date-time-picker";
import { Textarea } from "@/components/ui/textarea";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { Spinner } from "@/components/ui/spinner";

type Props = {
  snapshot?: TransactionEditSnapshot; sessionEnded: boolean; type: "income" | "expense";
  options: { accounts: { id: string; name: string }[]; categories: { id: string; name: string }[] };
  fields: { [Key in keyof EditFormInput]: Key extends "amount" | "note" ? UseFormRegisterReturn<Key> : ControllerRenderProps<EditFormInput, Key> };
  errors: FieldErrors<EditFormInput>; busy: boolean; failure?: PresentedAPIError; failureRef: Ref<HTMLDivElement>;
  returnTo: string; onSubmit: SubmitEventHandler<HTMLFormElement>; onTypeChange: (type: "income" | "expense") => void;
};

export function TransactionEditView({ snapshot, sessionEnded, type, options, fields, errors, busy, failure, failureRef, returnTo, onSubmit, onTypeChange }: Props) {
  if (sessionEnded) return <p role="status">เซสชันสิ้นสุดแล้ว กำลังกลับไปหน้าเข้าสู่ระบบ</p>;
  const supported = snapshot && ["income", "expense"].includes(snapshot.transaction.type);
  return <section className="mx-auto flex w-full max-w-2xl min-w-0 flex-col gap-4">
    <header className="flex flex-wrap items-center justify-between gap-3"><h1 className="text-page-title font-semibold">แก้ไขธุรกรรม</h1><Link href={returnTo} className={buttonVariants({ variant: "outline" })}>กลับรายการ</Link></header>
    {failure && <Alert ref={failureRef} tabIndex={-1} variant="destructive"><AlertTitle>ตรวจข้อมูลการแก้ไข</AlertTitle><AlertDescription><p>{failure.message}</p>{failure.requestId && <p className="break-all">รหัสอ้างอิง: {failure.requestId}</p>}</AlertDescription></Alert>}
    {snapshot && !supported && <Alert><AlertTitle>รายการนี้ยังแก้ไขไม่ได้</AlertTitle><AlertDescription>หน้านี้รองรับเฉพาะรายรับและรายจ่าย</AlertDescription></Alert>}
    {supported && <Card>
      <CardHeader><CardTitle>ข้อมูลธุรกรรม</CardTitle><CardDescription>Version {snapshot.transaction.version}</CardDescription></CardHeader>
      <CardContent><form noValidate onSubmit={onSubmit}><FieldGroup>
        <Field data-disabled={busy}><FieldLabel>ประเภท</FieldLabel><ToggleGroup value={[type]} onValueChange={(next) => { if (next[0] === "income" || next[0] === "expense") onTypeChange(next[0]); }} aria-label="ประเภทธุรกรรม" disabled={busy}>
          <ToggleGroupItem value="income">รายรับ</ToggleGroupItem><ToggleGroupItem value="expense">รายจ่าย</ToggleGroupItem>
        </ToggleGroup></Field>
        <Field data-disabled={busy} data-invalid={Boolean(errors.accountId)}><FieldLabel htmlFor="edit-account">{type === "expense" ? "บัญชีต้นทาง" : "บัญชีปลายทาง"}</FieldLabel>
          <OptionSelect id="edit-account" {...fields.accountId} options={options.accounts} placeholder="เลือกบัญชี" disabled={busy} aria-invalid={Boolean(errors.accountId)} aria-describedby="edit-account-error" />
          <FieldError id="edit-account-error" errors={[errors.accountId]} />
        </Field>
        <Field data-disabled={busy} data-invalid={Boolean(errors.categoryId)}><FieldLabel htmlFor="edit-category">{type === "expense" ? "หมวดรายจ่าย" : "หมวดรายรับ"}</FieldLabel>
          <OptionSelect id="edit-category" {...fields.categoryId} options={options.categories} placeholder="เลือกหมวด" disabled={busy} aria-invalid={Boolean(errors.categoryId)} aria-describedby="edit-category-error" />
          <FieldError id="edit-category-error" errors={[errors.categoryId]} />
        </Field>
        <Field data-disabled={busy} data-invalid={Boolean(errors.amount)}><FieldLabel htmlFor="edit-amount">จำนวนเงิน (บาท)</FieldLabel>
          <Input id="edit-amount" {...fields.amount} disabled={busy} inputMode="decimal" aria-invalid={Boolean(errors.amount)} aria-describedby="edit-amount-help edit-amount-error" />
          <FieldDescription id="edit-amount-help">฿0.01–฿999,999,999,999.99 ทศนิยมไม่เกิน 2 ตำแหน่ง</FieldDescription><FieldError id="edit-amount-error" errors={[errors.amount]} />
        </Field>
        <Field data-disabled={busy} data-invalid={Boolean(errors.occurredAt)}><FieldDescription>วันและเวลา (Asia/Bangkok)</FieldDescription>
          <DateTimePicker id="edit-time" {...fields.occurredAt} disabled={busy} aria-invalid={Boolean(errors.occurredAt)} aria-describedby="edit-time-help edit-time-error" />
          <FieldDescription id="edit-time-help">ไม่ก่อนวันเริ่มติดตามของบัญชี และไม่ล่วงหน้าเกิน 5 นาที</FieldDescription><FieldError id="edit-time-error" errors={[errors.occurredAt]} />
        </Field>
        <Field data-disabled={busy} data-invalid={Boolean(errors.note)}><FieldLabel htmlFor="edit-note">หมายเหตุ (ไม่บังคับ)</FieldLabel>
          <Textarea id="edit-note" {...fields.note} disabled={busy} aria-invalid={Boolean(errors.note)} aria-describedby="edit-note-help edit-note-error" />
          <FieldDescription id="edit-note-help">ไม่เกิน 500 ตัวอักษร</FieldDescription><FieldError id="edit-note-error" errors={[errors.note]} />
        </Field>
        <Button type="submit" disabled={busy}>{busy && <Spinner aria-label="กำลังบันทึก" />}บันทึกการแก้ไข</Button>
      </FieldGroup></form></CardContent>
    </Card>}
  </section>;
}
