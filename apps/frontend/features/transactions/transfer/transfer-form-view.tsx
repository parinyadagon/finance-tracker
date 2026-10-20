"use client";

import Link from "next/link";
import type { SubmitEventHandler } from "react";
import type { ControllerRenderProps, FieldErrors, UseFormRegisterReturn } from "react-hook-form";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { OptionSelect } from "@/components/ui/option-select";
import { DateTimePicker } from "@/components/ui/date-time-picker";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import type { TransactionViewsStatus } from "@/features/transactions/model/use-transaction-views";
import type { TransferViews } from "@/features/transactions/api/browser";
import type { TransferFormInput } from "./transfer-schema";
import type { classifyTransactionFailure } from "@/features/transactions/model/transaction-failure";
import { AccountBalances, RecentTransactions } from "@/features/transactions/recent/recent-transactions";
import { TransactionTypeNavigation } from "@/features/transactions/components/transaction-type-navigation";

type TransferFieldBindings = { [Field in keyof TransferFormInput]: Field extends "amount" | "note" ? UseFormRegisterReturn<Field> : ControllerRenderProps<TransferFormInput, Field> };

type TransferFormViewProps = {
  fields: TransferFieldBindings;
  errors: FieldErrors<TransferFormInput>;
  views: TransferViews;
  viewsStatus: TransactionViewsStatus;
  options: Pick<TransferViews, "accounts" | "categories">;
  locked: boolean;
  pending: boolean;
  busy: boolean;
  hasIntent: boolean;
  failure?: ReturnType<typeof classifyTransactionFailure>;
  readFailure: boolean;
  notice?: string;
  onSubmit: SubmitEventHandler<HTMLFormElement>;
  onRetry: () => void;
  onReload: () => void;
  onTypeChange: (type: "income" | "expense" | "transfer") => void;
};

export function TransferFormView({ fields, errors, views, viewsStatus, options, locked, pending, busy, hasIntent, failure, readFailure, notice, onSubmit, onRetry, onReload, onTypeChange }: TransferFormViewProps) {
  return <section className="mx-auto flex w-full max-w-2xl flex-col gap-4">
    <header><h1 className="text-page-title font-semibold">โอนเงิน</h1><p className="text-sm text-muted-foreground">ย้ายเงินระหว่างบัญชีการเงินของคุณ ยอดรวมไม่เปลี่ยน</p></header>
    <TransactionTypeNavigation type="transfer" onTypeChange={onTypeChange}>
    {notice && <p role="status">{notice}</p>}
    <Card>
      <CardHeader><CardTitle>ข้อมูลการโอนเงิน</CardTitle><CardDescription>เลือกบัญชีต้นทางและปลายทางที่ใช้งานอยู่</CardDescription></CardHeader>
      <CardContent className="flex flex-col gap-4">
        {!hasIntent && views.accounts.length < 2 && <Alert>
          <AlertTitle>ต้องมีบัญชีที่ใช้งานอย่างน้อย 2 บัญชี</AlertTitle>
          <AlertDescription>เพิ่มบัญชีอีกบัญชีเพื่อโอนเงิน
            <Link href="/settings/accounts" className={buttonVariants({ variant: "outline" })}>จัดการบัญชี</Link>
          </AlertDescription>
        </Alert>}
        <form noValidate onSubmit={onSubmit}>
          <FieldGroup>
            <Field data-invalid={Boolean(errors.sourceAccountId)} data-disabled={locked}>
              <FieldLabel htmlFor="transfer-account">บัญชีต้นทาง</FieldLabel>
              <OptionSelect id="transfer-account" disabled={locked} aria-invalid={Boolean(errors.sourceAccountId)} aria-describedby="transfer-account-error"  {...fields.sourceAccountId} options={options.accounts} placeholder="เลือกบัญชี" />
              <FieldError id="transfer-account-error" errors={[errors.sourceAccountId]} />
              <FieldDescription>ใช้บัญชีต้นทางจากรายการโอนล่าสุดเมื่อบัญชียังใช้งาน กรุณาเลือกปลายทางเอง</FieldDescription>
            </Field>
            <Field data-invalid={Boolean(errors.destinationAccountId)} data-disabled={locked}>
              <FieldLabel htmlFor="transfer-destination">บัญชีปลายทาง</FieldLabel>
              <OptionSelect id="transfer-destination" disabled={locked} aria-invalid={Boolean(errors.destinationAccountId)} aria-describedby="transfer-destination-error"  {...fields.destinationAccountId} options={options.accounts} placeholder="เลือกบัญชีปลายทาง" />
              <FieldError id="transfer-destination-error" errors={[errors.destinationAccountId]} />
            </Field>
            <Field data-invalid={Boolean(errors.amount)} data-disabled={locked}>
              <FieldLabel htmlFor="transfer-amount">จำนวนเงิน (บาท)</FieldLabel>
              <Input id="transfer-amount" inputMode="decimal" disabled={locked} aria-invalid={Boolean(errors.amount)} aria-describedby="transfer-amount-help transfer-amount-error" {...fields.amount} />
              <FieldDescription id="transfer-amount-help">฿0.01–฿999,999,999,999.99 ทศนิยมไม่เกิน 2 ตำแหน่ง</FieldDescription>
              <FieldError id="transfer-amount-error" errors={[errors.amount]} />
            </Field>
            <Field data-invalid={Boolean(errors.occurredAt)} data-disabled={locked}>
              <FieldDescription>วันและเวลา (Asia/Bangkok)</FieldDescription>
              <DateTimePicker id="transfer-time" disabled={locked} aria-invalid={Boolean(errors.occurredAt)} aria-describedby="transfer-time-help transfer-time-error" {...fields.occurredAt} />
              <FieldDescription id="transfer-time-help">ไม่ก่อนวันเริ่มติดตามของบัญชี และไม่ล่วงหน้าเกิน 5 นาที</FieldDescription>
              <FieldError id="transfer-time-error" errors={[errors.occurredAt]} />
            </Field>
            <Field data-invalid={Boolean(errors.note)} data-disabled={locked}>
              <FieldLabel htmlFor="transfer-note">หมายเหตุ (ไม่บังคับ)</FieldLabel>
              <Textarea id="transfer-note" disabled={locked} aria-invalid={Boolean(errors.note)} aria-describedby="transfer-note-help transfer-note-error" {...fields.note} />
              <FieldDescription id="transfer-note-help">ไม่เกิน 500 ตัวอักษร</FieldDescription>
              <FieldError id="transfer-note-error" errors={[errors.note]} />
            </Field>
            {failure && <Alert variant="destructive"><AlertTitle>ตรวจผลการบันทึก</AlertTitle><AlertDescription>
              <p>{failure.message}</p>
              {failure.requestId && <p>รหัสอ้างอิง: {failure.requestId}</p>}
              {hasIntent && <div className="flex flex-wrap gap-2">
                <Button type="button" disabled={busy || pending} onClick={onRetry}>ตรวจผล / ลองอีกครั้ง</Button>
                <Button type="button" variant="outline" disabled={busy || pending} onClick={onReload}>ตรวจรายการล่าสุด</Button>
              </div>}
              {!hasIntent && !readFailure && views.accounts.length >= 2 && <Button type="button" variant="outline" disabled={busy} onClick={onReload}>โหลดตัวเลือกอีกครั้ง</Button>}
            </AlertDescription></Alert>}
            <Button type="submit" disabled={locked || views.accounts.length < 2}>{pending && <Spinner aria-label="กำลังบันทึก" />}บันทึกการโอนเงิน</Button>
          </FieldGroup>
        </form>
      </CardContent>
    </Card>
    {readFailure && <Alert variant="destructive"><AlertTitle>{notice ? "บันทึกสำเร็จ แต่โหลดรายการและยอดใหม่ไม่ได้" : "โหลดข้อมูลล่าสุดไม่ได้"}</AlertTitle><AlertDescription>
      <p>กรุณาโหลดรายการและยอดล่าสุดอีกครั้ง</p>
      <Button type="button" variant="outline" disabled={busy} onClick={onReload}>โหลดข้อมูลอีกครั้ง</Button>
    </AlertDescription></Alert>}
    {viewsStatus === "ready" ? <>
      <AccountBalances accounts={views.accounts} />
      <RecentTransactions transactions={views.recent} />
    </> : viewsStatus === "loading" ? <p role="status">กำลังโหลดรายการและยอดล่าสุด…</p> : null}
    </TransactionTypeNavigation>
  </section>;
}
