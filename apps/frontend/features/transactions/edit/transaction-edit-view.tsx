"use client";

import Link from "next/link";
import type { Ref, SubmitEventHandler } from "react";
import type { ControllerRenderProps, FieldError as FormFieldError, FieldPath, UseFormRegisterReturn } from "react-hook-form";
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
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import type { TransactionDetailResponse } from "@/lib/api/generated/ledger";
import { formatTransactionInstant, formatTransactionMoney } from "@/features/transactions/recent/presentation";

type TransactionEditOptions = { accounts: TransactionEditOption[]; categories: TransactionEditOption[] };

type TransactionEditOption = { id: string; name: string };

type TransactionBalanceWarning = { name: string; balanceMinor: string };

type EditFieldBindings = { [Key in FieldPath<EditFormInput>]: Key extends "amount" | "note" ? UseFormRegisterReturn<Key> : ControllerRenderProps<EditFormInput, Key> };

type Props = {
  onDelete?: () => void;
  snapshot?: TransactionEditSnapshot; sessionEnded: boolean; type: EditFormInput["type"];
  options: TransactionEditOptions;
  balanceWarning?: TransactionBalanceWarning;
  fields: EditFieldBindings;
  errors: Partial<Record<FieldPath<EditFormInput>, FormFieldError | undefined>>; busy: boolean; failure?: PresentedAPIError; failureRef: Ref<HTMLDivElement>;
  returnTo: string; onSubmit: SubmitEventHandler<HTMLFormElement>; onTypeChange: (type: EditFormInput["type"]) => void;
  blocked: boolean; latest?: TransactionDetailResponse; confirmReplace: boolean;
  notice?: string; reading: boolean; showReload: boolean; onReload: () => void;
  canUseLatest: boolean; onUseLatest: () => void; saved: boolean; onReturnSaved: () => void;
  onRequestReplace: () => void; onCancelReplace: () => void; onConfirmReplace: () => void;
};

export function TransactionEditView({ snapshot, sessionEnded, type, options, balanceWarning, fields, errors, busy, failure, failureRef, returnTo, onSubmit, onTypeChange, blocked, latest, confirmReplace, onRequestReplace, onCancelReplace, onConfirmReplace, notice, reading, showReload, onReload, canUseLatest, onUseLatest, saved, onReturnSaved, onDelete }: Props) {
  if (sessionEnded) return <p role="status">เซสชันสิ้นสุดแล้ว กำลังกลับไปหน้าเข้าสู่ระบบ</p>;
  const supported = snapshot && ["income", "expense", "transfer"].includes(snapshot.transaction.type);
  return <section className="mx-auto flex w-full max-w-2xl min-w-0 flex-col gap-4">
    <header className="flex flex-wrap items-center justify-between gap-3"><h1 className="text-page-title font-semibold">แก้ไขธุรกรรม</h1><div className="flex flex-wrap gap-2"><Link href={returnTo} className={buttonVariants({ variant: "outline" })}>กลับรายการ</Link>{onDelete && <Button variant="destructive" disabled={busy || saved} onClick={onDelete}>ลบรายการที่บันทึกอยู่</Button>}</div></header>
    {failure && <Alert ref={failureRef} tabIndex={-1} variant="destructive"><AlertTitle>ตรวจข้อมูลการแก้ไข</AlertTitle><AlertDescription><p>{failure.message}</p>{failure.requestId && <p className="break-all">รหัสอ้างอิง: {failure.requestId}</p>}</AlertDescription></Alert>}
    {notice && <p role="status">{notice}</p>}
    {showReload && <Button variant="outline" disabled={reading} onClick={onReload}>{reading && <Spinner />}ตรวจผล / โหลดข้อมูลล่าสุด</Button>}
    {saved && <Button disabled={reading} onClick={onReturnSaved}>ลองกลับรายการอีกครั้ง</Button>}
    {snapshot && !supported && <Alert><AlertTitle>รายการนี้ยังแก้ไขไม่ได้</AlertTitle><AlertDescription>หน้านี้รองรับรายรับ รายจ่าย และโอนเงิน</AlertDescription></Alert>}
    {latest && <Card>
      <CardHeader><CardTitle>ข้อมูลล่าสุดจากระบบ · Version {latest.version}</CardTitle><CardDescription>เปรียบเทียบกับค่าที่กรอกด้านล่างก่อนตัดสินใจ</CardDescription></CardHeader>
      <CardContent className="flex min-w-0 flex-col gap-3">
        <dl className="grid min-w-0 gap-1 text-sm">
          <dt>ประเภทล่าสุด</dt><dd>{latest.type === "income" ? "รายรับ" : latest.type === "expense" ? "รายจ่าย" : latest.type === "transfer" ? "โอนเงิน" : "รายการนี้ยังแก้ไขไม่ได้"}</dd>
          <dt>จำนวนเงินล่าสุด</dt><dd className="tabular-nums">{formatTransactionMoney(latest.amountMinor)}</dd>
          <dt>บัญชีต้นทางล่าสุด</dt><dd className="break-words">{latest.sourceAccountName ?? "ไม่มีบัญชีต้นทาง"}{latest.sourceAccountArchived ? " (เก็บถาวร)" : ""}</dd>
          <dt>บัญชีปลายทางล่าสุด</dt><dd className="break-words">{latest.destinationAccountName ?? "ไม่มีบัญชีปลายทาง"}{latest.destinationAccountArchived ? " (เก็บถาวร)" : ""}</dd>
          <dt>หมวดล่าสุด</dt><dd className="break-words">{latest.categoryName ?? "ไม่มีหมวด"}{latest.categoryArchived ? " (เก็บถาวร)" : ""}</dd>
          <dt>วันเวลาล่าสุด</dt><dd>{formatTransactionInstant(latest.occurredAt)} (Asia/Bangkok)</dd>
          <dt>หมายเหตุล่าสุด</dt><dd className="whitespace-pre-wrap break-words">{latest.note ?? "ไม่มีหมายเหตุ"}</dd>
        </dl>
        {["income", "expense", "transfer"].includes(latest.type) && <Button variant="outline" disabled={busy} onClick={onRequestReplace}>ใช้ข้อมูลล่าสุดในฟอร์ม</Button>}
        {canUseLatest && <><p role="status">ข้อมูลล่าสุดตรงกับค่าที่ส่งและค่าที่กรอก สามารถกลับรายการโดยไม่บันทึกซ้ำ</p><Button disabled={reading} onClick={onUseLatest}>ใช้ผลล่าสุดและกลับรายการ</Button></>}
      </CardContent>
    </Card>}
    <AlertDialog open={confirmReplace} onOpenChange={(open) => { if (!open) onCancelReplace(); }}>
      <AlertDialogContent><AlertDialogHeader><AlertDialogTitle>แทนค่าฟอร์มด้วยข้อมูลล่าสุด?</AlertDialogTitle><AlertDialogDescription>ค่าที่กรอกไว้จะถูกแทนที่ ยังไม่มีการส่งคำสั่งบันทึกใหม่</AlertDialogDescription></AlertDialogHeader>
        <AlertDialogFooter><AlertDialogCancel onClick={onCancelReplace}>เก็บค่าที่กรอก</AlertDialogCancel><AlertDialogAction onClick={onConfirmReplace}>ยืนยันแทนค่าฟอร์ม</AlertDialogAction></AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
    {supported && <Card>
      <CardHeader><CardTitle>ข้อมูลธุรกรรม</CardTitle><CardDescription>Version {snapshot.transaction.version}</CardDescription></CardHeader>
      <CardContent><form noValidate onSubmit={onSubmit}><FieldGroup>
        <Field data-disabled={busy}><FieldLabel>ประเภท</FieldLabel><ToggleGroup value={[type]} onValueChange={(next) => { if (next[0] === "income" || next[0] === "expense" || next[0] === "transfer") onTypeChange(next[0]); }} aria-label="ประเภทธุรกรรม" disabled={busy}>
          <ToggleGroupItem value="income">รายรับ</ToggleGroupItem><ToggleGroupItem value="expense">รายจ่าย</ToggleGroupItem><ToggleGroupItem value="transfer">โอนเงิน</ToggleGroupItem>
        </ToggleGroup></Field>
        {type !== "income" && <Field data-disabled={busy} data-invalid={Boolean(errors.sourceAccountId)}><FieldLabel htmlFor="edit-source">บัญชีต้นทาง</FieldLabel>
          <OptionSelect id="edit-source" {...fields.sourceAccountId} options={options.accounts} placeholder="เลือกบัญชีต้นทาง" disabled={busy} aria-invalid={Boolean(errors.sourceAccountId)} aria-describedby={`edit-account-error${balanceWarning ? " edit-account-warning" : ""}`} />
          <FieldError id="edit-account-error" errors={[errors.sourceAccountId]} />
        </Field>}
        {type !== "expense" && <Field data-disabled={busy} data-invalid={Boolean(errors.destinationAccountId)}><FieldLabel htmlFor="edit-destination">บัญชีปลายทาง</FieldLabel>
          <OptionSelect id="edit-destination" {...fields.destinationAccountId} options={options.accounts} placeholder="เลือกบัญชีปลายทาง" disabled={busy} aria-invalid={Boolean(errors.destinationAccountId)} aria-describedby={`${type === "transfer" ? "edit-destination-error" : "edit-account-error"}${type === "income" && balanceWarning ? " edit-account-warning" : ""}`} />
          <FieldError id={type === "transfer" ? "edit-destination-error" : "edit-account-error"} errors={[errors.destinationAccountId]} />
        </Field>}
        {balanceWarning && <Alert id="edit-account-warning"><AlertTitle>คำเตือน: ยอดติดลบ ยังสามารถบันทึกรายการได้</AlertTitle>
          <AlertDescription><p className="break-words">{balanceWarning.name}</p><p>ยอดคงเหลือปัจจุบัน: <span className="tabular-nums">{formatTransactionMoney(balanceWarning.balanceMinor)}</span></p></AlertDescription>
        </Alert>}
        {type !== "transfer" && <Field data-disabled={busy} data-invalid={Boolean(errors.categoryId)}><FieldLabel htmlFor="edit-category">{type === "expense" ? "หมวดรายจ่าย" : "หมวดรายรับ"}</FieldLabel>
          <OptionSelect id="edit-category" {...fields.categoryId} options={options.categories} placeholder="เลือกหมวด" disabled={busy} aria-invalid={Boolean(errors.categoryId)} aria-describedby="edit-category-error" />
          <FieldError id="edit-category-error" errors={[errors.categoryId]} />
        </Field>}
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
        <Button type="submit" disabled={busy || blocked}>{reading && <Spinner aria-label="กำลังดำเนินการ" />}บันทึกการแก้ไข</Button>
      </FieldGroup></form></CardContent>
    </Card>}
  </section>;
}
