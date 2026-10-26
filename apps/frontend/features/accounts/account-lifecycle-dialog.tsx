"use client";

import { useRef } from "react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { AlertDialog, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import type { AccountFailure } from "./account-form-dialog";
import type { AccountChoice, AccountObservation } from "./model";
import { formatMinorBaht } from "./adapters";

type AccountLifecycleDialogProps = {
  open: boolean; choice?: AccountChoice; failure?: AccountFailure; notice?: string; pending: boolean; blocked: boolean;
  latest?: AccountObservation; latestReady: boolean; finalFocus: () => HTMLElement | null;
  onClose: () => void; onConfirm: () => void; onRefresh: () => void; onReconfirm: () => void; onRename: () => void;
};
const actionNames = { archive: "เก็บบัญชี", unarchive: "นำกลับมาใช้งาน", delete: "ลบบัญชีถาวร" };

export function AccountLifecycleDialog({ open, choice, failure, notice, pending, blocked, latest, latestReady, finalFocus, onClose, onConfirm, onRefresh, onReconfirm, onRename }: AccountLifecycleDialogProps) {
  const cancel = useRef<HTMLButtonElement>(null);
  if (!choice) return null;
  const { account, action } = choice;
  return <AlertDialog open={open} onOpenChange={(next, details) => { if (pending) { details.cancel(); return; } if (!next) onClose(); }}>
    <AlertDialogContent initialFocus={cancel} finalFocus={finalFocus} className="[overflow-wrap:anywhere]">
      <AlertDialogHeader>
        <AlertDialogTitle>{actionNames[action]} {account.name}?</AlertDialogTitle>
        <AlertDialogDescription>{action === "delete" ? "ลบถาวรและเรียกคืนไม่ได้ ระบบตรวจประวัติ ข้อมูลอ้างอิง และบัญชีที่ใช้งานล่าสุดก่อนลบ" : action === "archive" ? "บัญชียังมีประวัติและยอดรวมเดิม แต่เลือกสำหรับรายการใหม่ไม่ได้" : "กลับไปเลือกบัญชีนี้สำหรับรายการใหม่ได้ เมื่อชื่อไม่ชนกับบัญชีที่ใช้งาน"}</AlertDialogDescription>
      </AlertDialogHeader>
      <p className="text-sm">ยอดคงเหลือ: <span className="tabular-nums break-all">{formatMinorBaht(account.balanceMinor)}</span> · เวอร์ชัน {account.version}</p>
      {action === "archive" && BigInt(account.balanceMinor) !== BigInt(0) && <Alert><AlertTitle>ยอดไม่เป็นศูนย์</AlertTitle><AlertDescription>บัญชีนี้{BigInt(account.balanceMinor) < BigInt(0) ? "มียอดติดลบ" : "ยังมียอดคงเหลือ"} คุณยังยืนยันเก็บบัญชีได้ ยอดนี้ยังรวมในยอดเงินรวม</AlertDescription></Alert>}
      {failure && <Alert variant="destructive"><AlertTitle>ยังดำเนินการไม่ได้</AlertTitle><AlertDescription><p>{failure.message}</p>{failure.requestId && <p>รหัสอ้างอิง: {failure.requestId}</p>}</AlertDescription></Alert>}
      {blocked && <Button variant="outline" disabled={pending} onClick={onRefresh}>ตรวจสถานะบัญชี</Button>}
      {latestReady && <Alert><AlertTitle>ข้อมูลบัญชีล่าสุด</AlertTitle><AlertDescription>
        {latest?.kind === "present" ? <p>{latest.account.name} · {latest.account.archived ? "เก็บไว้" : "ใช้งาน"} · {formatMinorBaht(latest.account.balanceMinor)} · เวอร์ชัน {latest.account.version}</p> : <p>ไม่พบบัญชีในข้อมูลล่าสุด</p>}
        <p>ข้อมูลปัจจุบันไม่ยืนยันผลของคำขอก่อนหน้า</p>
        <Button variant="outline" disabled={pending} onClick={onReconfirm}>{latest?.kind === "present" ? "ใช้ข้อมูลล่าสุดเพื่อตัดสินใจใหม่" : "รับทราบข้อมูลล่าสุด"}</Button>
      </AlertDescription></Alert>}
      {failure?.nextAction === "rename" && !blocked && <Button variant="outline" disabled={pending} onClick={onRename}>เปลี่ยนชื่อบัญชีที่เก็บไว้</Button>}
      {notice && <p role="status" className="text-sm">{notice}</p>}
      <AlertDialogFooter>
        <Button ref={cancel} variant="outline" disabled={pending} onClick={onClose}>ยกเลิก</Button>
        <Button variant={action === "delete" ? "destructive" : "default"} disabled={pending || blocked} onClick={onConfirm}>{pending ? "กำลังดำเนินการ…" : `ยืนยัน${actionNames[action]}`}</Button>
      </AlertDialogFooter>
    </AlertDialogContent>
  </AlertDialog>;
}
