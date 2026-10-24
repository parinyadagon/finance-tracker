"use client";

import Link from "next/link";
import type { SubmitEventHandler } from "react";
import type { ControllerRenderProps } from "react-hook-form";
import type { TransactionDetailResponse } from "@/lib/api/generated/ledger";
import type { PresentedAPIError } from "@/lib/api/error-presenter";
import type { AdjustmentReasonDraft } from "./adjustment-reason-schema";
import { formatTransactionAmount, formatTransactionInstant } from "@/features/transactions/recent/presentation";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Textarea } from "@/components/ui/textarea";

type AdjustmentReasonViewProps = {
  transaction: TransactionDetailResponse; binding: ControllerRenderProps<AdjustmentReasonDraft, "reason">; error?: string;
  failure?: PresentedAPIError; latest?: TransactionDetailResponse; draft: string; preparing: boolean; busy: boolean; blocked: boolean; ended: boolean;
  saved: boolean; notice?: string; observed: boolean; returnTo: string; onSubmit: SubmitEventHandler<HTMLFormElement>;
  onRead: () => void; onLoadLatest: () => void; onKeepDraft: () => void; onObserved: () => void; onReturn: () => void; onDelete?: () => void;
};
export function AdjustmentReasonView({ transaction, binding, error, failure, latest, draft, preparing, busy, blocked, ended, saved, notice, observed, returnTo, onSubmit, onRead, onLoadLatest, onKeepDraft, onObserved, onReturn, onDelete }: AdjustmentReasonViewProps) {
  if (ended) return <p role="status">เซสชันสิ้นสุดแล้ว กำลังกลับไปหน้าเข้าสู่ระบบ</p>;
  return <section className="mx-auto flex w-full min-w-0 max-w-2xl flex-col gap-4"><header><h1 className="text-page-title font-semibold">แก้เหตุผล Adjustment</h1><p>แก้ได้เฉพาะเหตุผล บัญชี จำนวนเงิน และเวลาเป็นข้อมูลที่บันทึกแล้ว</p></header>
    {preparing && <p role="status">กำลังเตรียมฟอร์ม…</p>}
    <Card><CardHeader><CardTitle>ปรับยอด</CardTitle></CardHeader><CardContent className="flex flex-col gap-2">
      <p className="break-words">บัญชี {transaction.destinationAccountName ?? transaction.sourceAccountName}</p><p className="break-all tabular-nums">{formatTransactionAmount(transaction)}</p>
      <p><time dateTime={transaction.occurredAt}>{formatTransactionInstant(transaction.occurredAt)}</time> (Asia/Bangkok)</p><p>Version {transaction.version}</p>
      <p className="whitespace-pre-wrap break-words">เหตุผลที่บันทึก {transaction.note}</p>
      {onDelete && <Button type="button" variant="outline" disabled={busy || blocked} onClick={onDelete}>ลบ Adjustment ที่บันทึก</Button>}
    </CardContent></Card>
    {notice && <p role="status">{notice}</p>}
    {failure && <Alert variant="destructive"><AlertTitle>ตรวจผลการแก้เหตุผล</AlertTitle><AlertDescription><p>{failure.message}</p>{failure.requestId && <p>รหัสอ้างอิง: {failure.requestId}</p>}</AlertDescription></Alert>}
    {saved ? <Button type="button" variant="outline" disabled={busy} onClick={onReturn}>กลับรายการ / โหลดข้อมูลอีกครั้ง</Button> : <>
      {blocked && <Button type="button" variant="outline" disabled={busy} onClick={onRead}>ตรวจผล / โหลดข้อมูลล่าสุด</Button>}
      {latest && <Alert><AlertTitle>ข้อมูลล่าสุดเปลี่ยนแล้ว</AlertTitle><AlertDescription><p className="whitespace-pre-wrap break-words">เหตุผลล่าสุด {latest.note}</p><p className="whitespace-pre-wrap break-words">เหตุผลที่กรอก {draft}</p><p>Version ล่าสุด {latest.version}</p>
        <div className="flex flex-wrap gap-2"><Button type="button" variant="outline" disabled={busy} onClick={onLoadLatest}>โหลดเหตุผลล่าสุดแทนที่ draft</Button><Button type="button" variant="outline" disabled={busy} onClick={onKeepDraft}>ใช้ version ล่าสุดและเก็บเหตุผลที่กรอก</Button>
          {observed && <Button type="button" disabled={busy} onClick={onObserved}>ยอมรับข้อมูลล่าสุดมีเหตุผลนี้แล้ว</Button>}</div>
      </AlertDescription></Alert>}
      <Card><CardContent><form noValidate onSubmit={onSubmit} className="flex flex-col gap-3"><Field data-invalid={Boolean(error)}><FieldLabel htmlFor="adjustment-reason">เหตุผล</FieldLabel><Textarea id="adjustment-reason" {...binding} disabled={busy} aria-invalid={Boolean(error)} aria-describedby="adjustment-reason-help adjustment-reason-error" /><FieldDescription id="adjustment-reason-help">จำเป็น 1–500 ตัวอักษร</FieldDescription><FieldError id="adjustment-reason-error">{error}</FieldError></Field><Button type="submit" disabled={busy || blocked}>บันทึกเหตุผล</Button></form></CardContent></Card>
    </>}
    <Link className="text-action-foreground underline" href={returnTo}>กลับรายการ</Link>
  </section>;
}
