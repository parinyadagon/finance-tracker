"use client";

import Link from "next/link";
import { cn } from "cn";
import type { SubmitEventHandler } from "react";
import type { ControllerRenderProps, FieldErrors } from "react-hook-form";
import type { AccountSummaryResponse } from "@/lib/api/generated/ledger";
import type { ReconciliationDraft } from "./schema";
import type { ReconciliationState } from "./operation";
import { formatTransactionInstant, formatTransactionMoney } from "@/features/transactions/recent/presentation";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button, buttonVariants } from "@/components/ui/button";
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { OptionSelect } from "@/components/ui/option-select";
import { DateTimePicker } from "@/components/ui/date-time-picker";

type Bindings = {
  accountId: ControllerRenderProps<ReconciliationDraft, "accountId">;
  actualBalance: ControllerRenderProps<ReconciliationDraft, "actualBalance">;
  occurredAt: ControllerRenderProps<ReconciliationDraft, "occurredAt">;
  reason: ControllerRenderProps<ReconciliationDraft, "reason">;
};
type Option = { id: string; name: string };
type ReconciliationViewProps = {
  state: ReconciliationState; fields: Bindings; errors: FieldErrors<ReconciliationDraft>;
  options: Option[]; accounts?: AccountSummaryResponse[]; readState: "ready" | "loading" | "failed";
  invalidSelection: boolean; negative: boolean; preparing: boolean; onSubmit: SubmitEventHandler<HTMLFormElement>;
  onRetry: () => void; onReload: () => void; onNew: () => void;
};
export function ReconciliationView({ state, fields, errors, options, accounts, readState, invalidSelection, negative, preparing, onSubmit, onRetry, onReload, onNew }: ReconciliationViewProps) {
  const locked = preparing || state.kind === "pending" || state.kind === "unresolved" || state.kind === "saved";
  const failure = state.kind === "unresolved" || state.kind === "rejected" ? state.failure : undefined;
  const saved = state.kind === "saved" ? state : undefined;
  return <section className="mx-auto flex w-full min-w-0 max-w-2xl flex-col gap-4">
    <header><h1 className="text-page-title font-semibold">ปรับยอดบัญชีให้ตรงกับเงินจริง</h1><p className="text-sm text-muted-foreground">กรอกยอดเงินที่มีอยู่จริง ณ วันและเวลาที่เลือก ระบบจะเพิ่มหรือลดส่วนต่างให้ยอดตรงกัน ถ้ายอดตรงกันอยู่แล้ว จะไม่สร้างรายการใหม่</p></header>
    {preparing && <p role="status">กำลังเตรียมฟอร์ม…</p>}
    <p className="text-sm text-muted-foreground">ตัวอย่าง ยอดในระบบ 1,000 บาท แต่มีเงินจริง 950 บาท ระบบจะสร้างรายการปรับยอด −50 บาท</p>
    <p className="text-sm text-muted-foreground">หลังปรับยอดแล้ว หากเพิ่ม ลบ หรือกู้คืนรายการที่ลบ ยอดบัญชีรวมถึงยอดย้อนหลังยังเปลี่ยนได้ตามรายการเหล่านั้น</p>
    {invalidSelection && !locked && <Alert variant="destructive"><AlertTitle>บัญชีจากลิงก์ใช้ไม่ได้</AlertTitle><AlertDescription>กรุณาเลือกบัญชีที่ใช้งานด้วยตนเอง</AlertDescription></Alert>}
    {readState === "failed" && <Alert variant="destructive"><AlertTitle>โหลดบัญชีและยอดปัจจุบันไม่ได้</AlertTitle><AlertDescription><Button type="button" variant="outline" onClick={onReload}>โหลดข้อมูลอีกครั้ง</Button></AlertDescription></Alert>}
    {readState === "loading" && <p role="status">กำลังโหลดบัญชีและยอดปัจจุบัน…</p>}
    {!saved && <Card><CardHeader><CardTitle>ยอดเงินจริง</CardTitle><CardDescription>ยอดศูนย์และยอดติดลบใช้ได้ เหตุผลจำเป็นสำหรับการตรวจสอบ</CardDescription></CardHeader><CardContent>
      <form noValidate onSubmit={onSubmit}><FieldGroup>
        {Object.keys(errors).length > 0 && <p role="alert">กรุณาตรวจข้อมูลที่ระบุด้านล่าง</p>}
        <Field data-invalid={Boolean(errors.accountId)}><FieldLabel htmlFor="reconcile-account">บัญชี</FieldLabel>
          <OptionSelect id="reconcile-account" {...fields.accountId} options={options} placeholder="เลือกบัญชี" disabled={locked || readState !== "ready"} aria-invalid={Boolean(errors.accountId)} aria-describedby="reconcile-account-error" />
          <FieldError id="reconcile-account-error" errors={[errors.accountId]} />
        </Field>
        <Field data-invalid={Boolean(errors.actualBalance)}><FieldLabel htmlFor="reconcile-actual">ยอดเงินจริง (บาท)</FieldLabel>
          <Input id="reconcile-actual" {...fields.actualBalance} disabled={locked} inputMode="decimal" aria-invalid={Boolean(errors.actualBalance)} aria-describedby="reconcile-actual-help reconcile-actual-error" />
          <FieldDescription id="reconcile-actual-help">−92,233,720,368,547,758.08 ถึง 92,233,720,368,547,758.07 บาท ทศนิยมไม่เกิน 2 ตำแหน่ง</FieldDescription><FieldError id="reconcile-actual-error" errors={[errors.actualBalance]} />
        </Field>
        {negative && <Alert><AlertTitle>คำเตือน ยอดเงินจริงติดลบ</AlertTitle><AlertDescription>ยังสามารถบันทึกยอดที่ถูกต้องได้</AlertDescription></Alert>}
        <Field data-invalid={Boolean(errors.occurredAt)}><FieldDescription>วันและเวลา (Asia/Bangkok)</FieldDescription>
          <DateTimePicker id="reconcile-time" {...fields.occurredAt} disabled={locked} aria-invalid={Boolean(errors.occurredAt)} aria-describedby="reconcile-time-error" />
          <FieldError id="reconcile-time-error" errors={[errors.occurredAt]} />
        </Field>
        <Field data-invalid={Boolean(errors.reason)}><FieldLabel htmlFor="reconcile-reason">เหตุผล</FieldLabel>
          <Textarea id="reconcile-reason" {...fields.reason} disabled={locked} aria-invalid={Boolean(errors.reason)} aria-describedby="reconcile-reason-help reconcile-reason-error" />
          <FieldDescription id="reconcile-reason-help">จำเป็น 1–500 ตัวอักษร</FieldDescription><FieldError id="reconcile-reason-error" errors={[errors.reason]} />
        </Field>
        {failure && <Alert variant="destructive"><AlertTitle>ตรวจผลการปรับยอด</AlertTitle><AlertDescription><p>{failure.message}</p>{failure.requestId && <p>รหัสอ้างอิง: {failure.requestId}</p>}
          {state.kind === "unresolved" && <Button type="button" onClick={onRetry}>ตรวจผล / ลองอีกครั้งด้วยคำขอเดิม</Button>}
        </AlertDescription></Alert>}
        <Button type="submit" disabled={locked || readState !== "ready" || options.length === 0}>{state.kind === "pending" ? "กำลังบันทึก…" : "บันทึกยอดจริง"}</Button>
        {(state.kind === "pending" || state.kind === "unresolved") && <p role="status">เมื่อเปลี่ยนหน้าในแอป ระบบยังเก็บข้อมูลที่ส่งไว้ หากโหลดหน้าใหม่ ข้อมูลที่ยังไม่ยืนยันผลจะถูกล้าง</p>}
      </FieldGroup></form>
    </CardContent></Card>}
    {saved && <Card><CardHeader><CardTitle><span role="status">{saved.result.status === "created" ? "ปรับยอดสำเร็จ" : "ไม่พบส่วนต่าง"}</span></CardTitle><CardDescription>ผลนี้เป็นของการบันทึกครั้งเดิม แม้ยอดปัจจุบันเปลี่ยน ผลนี้จะยังเหมือนเดิม</CardDescription></CardHeader><CardContent className="flex flex-col gap-3">
      <p className="break-words">บัญชี {saved.submitted.options.find((item) => item.id === saved.submitted.accountId)?.name}</p>
      <p>ยอด ณ <time dateTime={saved.result.occurredAt}>{formatTransactionInstant(saved.result.occurredAt)}</time> (Asia/Bangkok)</p>
      <dl className="grid grid-cols-[auto_1fr] gap-2"><dt>ยอดตามระบบ</dt><dd className="break-all tabular-nums">{formatTransactionMoney(saved.result.calculatedBalanceMinor)}</dd><dt>ยอดเงินจริง</dt><dd className="break-all tabular-nums">{formatTransactionMoney(saved.result.actualBalanceMinor)}</dd><dt>ส่วนต่าง</dt><dd className="break-all tabular-nums">{BigInt(saved.result.differenceMinor) > BigInt(0) ? "+" : ""}{formatTransactionMoney(saved.result.differenceMinor)}</dd></dl>
      <p className="whitespace-pre-wrap break-words">เหตุผล {saved.submitted.command.reason}</p>
      {saved.result.status === "created" ? <Link className={cn(buttonVariants({ variant: "outline" }), "max-w-full whitespace-normal [overflow-wrap:anywhere]")} href={`/transactions/${saved.result.adjustment.id}/edit?returnTo=%2Ftransactions`}>แก้เหตุผลการปรับยอด</Link> : <p>ยอดตรงกันแล้ว จึงไม่สร้างรายการใหม่</p>}
      {saved.reads.kind !== "ready" && <Alert><AlertTitle>บันทึกสำเร็จแล้ว {saved.reads.kind === "failed" ? "แต่โหลดข้อมูลล่าสุดไม่ได้" : "กำลังตรวจข้อมูลล่าสุด"}</AlertTitle><AlertDescription><Button type="button" variant="outline" onClick={onReload}>โหลดข้อมูลอีกครั้ง</Button></AlertDescription></Alert>}
      <Button type="button" variant="outline" onClick={onNew}>เริ่มปรับยอดใหม่</Button>
    </CardContent></Card>}
    {accounts && <section aria-labelledby="reconcile-current-title"><h2 id="reconcile-current-title" className="mb-2 font-semibold">ยอดปัจจุบัน</h2><ul className="flex flex-col gap-2">{accounts.map((account) => <li key={account.id} className="flex flex-wrap justify-between gap-2"><span className="break-words">{account.name}</span><span className="break-all tabular-nums">{formatTransactionMoney(account.balanceMinor)}</span></li>)}</ul></section>}
    <Link className={cn(buttonVariants({ variant: "outline" }), "max-w-full self-start whitespace-normal [overflow-wrap:anywhere]")} href="/settings/accounts">กลับหน้าบัญชี</Link>
  </section>;
}
