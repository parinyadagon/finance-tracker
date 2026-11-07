"use client";
import { useRef, type ComponentProps, type RefObject } from "react";
import type { FieldErrors } from "react-hook-form";
import { Alert, AlertTitle, AlertDescription } from "@/components/ui/alert";
import { AlertDialog, AlertDialogContent, AlertDialogHeader, AlertDialogTitle, AlertDialogDescription, AlertDialogFooter } from "@/components/ui/alert-dialog";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Field, FieldLabel, FieldError, FieldGroup } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { OptionSelect } from "@/components/ui/option-select";
import type { CategoryFailure, CategoryIntent, ManagedCategory, Recovery } from "./model";
import type { CategoryFormInput } from "./schema";
import { categoryColors, categoryIcons } from "./schema";
import { colorNames, iconNames } from "./appearance";

type Binding = { value: string; onChange: (value: string) => void; onBlur: () => void };
type Props = { open: boolean; intent?: CategoryIntent; pending: boolean; blocked: boolean; failure?: CategoryFailure; notice?: string;
  recovery?: Recovery; observed: boolean; latest?: ManagedCategory; errors: FieldErrors<CategoryFormInput>;
  nameBinding: ComponentProps<typeof Input>; colorBinding: Binding; iconBinding: Binding; initialFocus: RefObject<HTMLInputElement | null>; finalFocus: () => HTMLElement | null;
  onClose: () => void; onSubmit: ComponentProps<"form">["onSubmit"]; onConfirm: () => void; onRefresh: () => void; onAdopt: (keepDraft: boolean) => void; onRename: () => void };
const actionNames = { archive: "เก็บหมวด", unarchive: "นำหมวดกลับมาใช้งาน", delete: "ลบหมวดถาวร" };
type RecoveryProps = Pick<Props, "intent" | "pending" | "failure" | "notice" | "blocked" | "observed" | "latest" | "onRefresh" | "onAdopt" | "onRename">;
function RecoveryPanel({ intent, pending, failure, notice, blocked, observed, latest, onRefresh, onAdopt, onRename }: RecoveryProps) {
  return <>
    {failure && <Alert variant="destructive"><AlertTitle>ยังดำเนินการไม่ได้</AlertTitle><AlertDescription><p>{failure.message}</p>{failure.requestId && <p>รหัสอ้างอิง: {failure.requestId}</p>}</AlertDescription></Alert>}
    {(blocked || failure) && <Button type="button" variant="outline" disabled={pending} onClick={onRefresh}>อ่านข้อมูลล่าสุด</Button>}
    {observed && <Alert><AlertTitle>ข้อมูลหมวดล่าสุด</AlertTitle><AlertDescription>
      {latest ? <p>{latest.name} · {latest.archived ? "เก็บไว้" : "ใช้งาน"} · เวอร์ชัน {latest.version}</p> : <p>{intent?.kind === "create" ? "อ่านรายการล่าสุดแล้ว ตรวจว่ามีหมวดที่ต้องการก่อนสร้างใหม่" : "ไม่พบหมวดในรายการล่าสุด"}</p>}
      <p>ข้อมูลปัจจุบันไม่พิสูจน์ผลคำขอก่อนหน้า การอ่านไม่ได้ส่งคำขอซ้ำ</p>
      <Button type="button" variant="outline" disabled={pending} className="max-w-full whitespace-normal" onClick={() => onAdopt(true)}>{intent?.kind === "create" ? "ตัดสินใจเริ่มคำขอสร้างใหม่" : !latest ? "รับทราบข้อมูลล่าสุด" : intent?.kind === "edit" ? "ใช้เวอร์ชันล่าสุดและคงค่าที่กรอก" : "ใช้ข้อมูลล่าสุดเพื่อตัดสินใจใหม่"}</Button>
      {latest && intent?.kind === "edit" && <Button type="button" variant="outline" disabled={pending} className="max-w-full whitespace-normal" onClick={() => onAdopt(false)}>แทนค่าฟอร์มด้วยข้อมูลล่าสุด</Button>}
    </AlertDescription></Alert>}
    {failure?.rename && !blocked && <Button type="button" variant="outline" disabled={pending} onClick={onRename}>เปลี่ยนชื่อหมวดที่เก็บไว้</Button>}
    {notice && <p role="status" className="text-sm">{notice}</p>}
  </>;
}
export function CategoryDialog(props: Props) {
  const cancel = useRef<HTMLButtonElement>(null);
  const { open, intent, pending, blocked, errors, nameBinding, colorBinding, iconBinding, initialFocus, finalFocus, onClose, onSubmit, onConfirm } = props;
  if (!intent) return null;
  if (intent.kind !== "create" && intent.kind !== "edit") return <AlertDialog open={open} onOpenChange={(next, details) => { if (pending) details.cancel(); else if (!next) onClose(); }}>
    <AlertDialogContent initialFocus={cancel} finalFocus={finalFocus} className="[overflow-wrap:anywhere]">
      <AlertDialogHeader><AlertDialogTitle>{actionNames[intent.kind]} {intent.base.name}?</AlertDialogTitle>
        <AlertDialogDescription>{intent.kind === "delete" ? "ลบถาวรและเรียกคืนไม่ได้ ระบบตรวจประวัติและข้อมูลอ้างอิงก่อนลบ แม้สถานะเปลี่ยนหลังเปิดหน้าต่างนี้" : intent.kind === "archive" ? "หมวดจะหายจากตัวเลือกใหม่และหมวดใช้บ่อย ประวัติและยอดเงินเดิมยังอยู่" : "กลับไปเลือกหมวดนี้สำหรับรายการใหม่ได้เมื่อชื่อไม่ชนในประเภทเดียวกัน"}</AlertDialogDescription></AlertDialogHeader>
      <p className="text-sm">{intent.base.type === "income" ? "รายรับ" : "รายจ่าย"} · เวอร์ชัน {intent.base.version}</p>
      <RecoveryPanel {...props} />
      <AlertDialogFooter><Button ref={cancel} variant="outline" disabled={pending} onClick={onClose}>ยกเลิก</Button><Button variant={intent.kind === "delete" ? "destructive" : "default"} disabled={pending || blocked} onClick={onConfirm}>{pending ? "กำลังดำเนินการ…" : `ยืนยัน${actionNames[intent.kind]}`}</Button></AlertDialogFooter>
    </AlertDialogContent>
  </AlertDialog>;
  const base = intent.kind === "edit" ? intent.base : undefined;
  const legacyColor = Boolean(colorBinding.value && !categoryColors.includes(colorBinding.value));
  const legacyIcon = Boolean(iconBinding.value && !categoryIcons.includes(iconBinding.value));
  return <Dialog open={open} disablePointerDismissal onOpenChange={(next, details) => { if (pending) details.cancel(); else if (!next) onClose(); }}>
    <DialogContent variant="form" closeDisabled={pending} initialFocus={base?.systemDefault ? undefined : initialFocus} finalFocus={finalFocus} className="md:max-w-lg [overflow-wrap:anywhere]">
      <form className="flex min-h-0 flex-1 flex-col" noValidate onSubmit={onSubmit}>
        <DialogHeader><DialogTitle>{base ? `แก้ไข ${base.name}` : "เพิ่มหมวดหมู่"}</DialogTitle><DialogDescription>{(base?.type ?? (intent.kind === "create" ? intent.type : "")) === "income" ? "หมวดรายรับ" : "หมวดรายจ่าย"} · {base?.archived ? "เก็บไว้" : "ใช้งาน"}{base?.systemDefault ? " · หมวดระบบ เปลี่ยนชื่อไม่ได้ แต่แก้สีและไอคอนได้" : " · ชื่อไม่ซ้ำกับหมวดที่ใช้งานในประเภทเดียวกัน ระบบตรวจชื่อซ้ำอีกครั้งเมื่อบันทึก"}</DialogDescription></DialogHeader>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4 [overflow-wrap:anywhere]"><FieldGroup>
          <Field data-invalid={Boolean(errors.name)}><FieldLabel htmlFor="category-name">ชื่อหมวด</FieldLabel><Input id="category-name" autoComplete="off" readOnly={base?.systemDefault} disabled={pending} aria-invalid={Boolean(errors.name)} aria-describedby="category-name-error" {...nameBinding} /><FieldError id="category-name-error" errors={[errors.name]} /></Field>
          <Field data-invalid={Boolean(errors.color)}><FieldLabel htmlFor="category-color">สีหมวด</FieldLabel><OptionSelect id="category-color" disabled={pending} aria-invalid={Boolean(errors.color)} aria-describedby="category-color-error" placeholder="เลือกสี" {...colorBinding} options={[...(legacyColor ? [{ id: colorBinding.value, name: `สีเดิม ${colorBinding.value} กรุณาเลือกใหม่` }] : []), ...categoryColors.map((id) => ({ id, name: `${colorNames[id] ?? id} (${id})` }))]} /><FieldError id="category-color-error" errors={[errors.color]} /></Field>
          <Field data-invalid={Boolean(errors.icon)}><FieldLabel htmlFor="category-icon">ไอคอนหมวด</FieldLabel><OptionSelect id="category-icon" disabled={pending} aria-invalid={Boolean(errors.icon)} aria-describedby="category-icon-error" placeholder="เลือกไอคอน" {...iconBinding} options={[...(legacyIcon ? [{ id: iconBinding.value, name: "ไอคอนเดิม กรุณาเลือกใหม่" }] : []), ...categoryIcons.map((id) => ({ id, name: iconNames[id] ?? id }))]} /><FieldError id="category-icon-error" errors={[errors.icon]} /></Field>
          {(legacyColor || legacyIcon) && <p className="text-sm">สีหรือไอคอนเดิมไม่อยู่ในตัวเลือกที่บันทึกได้ กรุณาเลือกค่าที่ระบบรองรับ ไม่มีการแทนค่าให้อัตโนมัติ</p>}
          <RecoveryPanel {...props} />
        </FieldGroup></div>
        <DialogFooter><Button type="button" variant="outline" disabled={pending} onClick={onClose}>ปิด</Button><Button type="submit" disabled={pending || blocked}>{pending ? "กำลังบันทึก…" : base ? "บันทึกการแก้ไข" : "เพิ่มหมวด"}</Button></DialogFooter>
      </form>
    </DialogContent>
  </Dialog>;
}
type DiscardProps = { open: boolean; onCancel: () => void; onDiscard: () => void };
export function CategoryDiscardDialog({ open, onCancel, onDiscard }: DiscardProps) {
  const keep = useRef<HTMLButtonElement>(null);
  return <AlertDialog open={open} onOpenChange={(next) => { if (!next) onCancel(); }}><AlertDialogContent initialFocus={keep} finalFocus={false}>
    <AlertDialogHeader><AlertDialogTitle>ทิ้งข้อมูลที่กรอกไว้?</AlertDialogTitle><AlertDialogDescription>การทิ้งข้อมูลไม่ยกเลิกคำขอที่อาจบันทึกแล้ว ข้อมูลล่าสุดไม่พิสูจน์ผลคำขอเดิม</AlertDialogDescription></AlertDialogHeader>
    <AlertDialogFooter><Button ref={keep} variant="outline" onClick={onCancel}>กรอกต่อ</Button><Button variant="destructive" onClick={onDiscard}>ทิ้งข้อมูล</Button></AlertDialogFooter>
  </AlertDialogContent></AlertDialog>;
}
