"use client";
import Link from "next/link";
import { cn } from "cn";

import { useRef, type ComponentProps, type Ref, type RefObject } from "react";
import type { FieldErrors } from "react-hook-form";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Button, buttonVariants } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel, FieldTitle } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { DatePicker } from "@/components/ui/date-picker";
import { Spinner } from "@/components/ui/spinner";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import type { AccountSummaryResponse } from "@/lib/api/generated/ledger";
import { formatLocalDate, formatMinorBaht } from "./adapters";
import type { AccountFormInput } from "./schema";

const typeNames: Record<string, string> = { cash: "เงินสด", bank: "ธนาคาร", e_wallet: "กระเป๋าเงิน" };
export type AccountFailure = { message: string; requestId?: string; uncertain?: boolean };

type AccountTypeBinding = { value: string; onChange: (value: string) => void; onBlur: () => void };

type AccountFormDialogProps = {
  open: boolean; onOpenChange: (open: boolean) => void;
  editing?: AccountSummaryResponse; conflict?: AccountSummaryResponse; failure?: AccountFailure;
  notice?: string;
  errors: FieldErrors<AccountFormInput>; isSubmitting: boolean; refreshing: boolean;
  nameBinding: ComponentProps<typeof Input>; balanceBinding: ComponentProps<typeof Input>;
  typeBinding: AccountTypeBinding;
  typeInputRef: Ref<HTMLButtonElement>;
  dateBinding: ComponentProps<typeof DatePicker>;
  initialFocus: RefObject<HTMLInputElement | null>; finalFocus: RefObject<HTMLButtonElement | null>;
  onSubmit: ComponentProps<"form">["onSubmit"]; onRefresh: () => void; onLoadConflict: () => void;
};

export function AccountFormDialog({ open, onOpenChange, editing, conflict, failure, notice, errors, isSubmitting, refreshing, nameBinding, balanceBinding, typeBinding, typeInputRef, dateBinding, initialFocus, finalFocus, onSubmit, onRefresh, onLoadConflict }: AccountFormDialogProps) {
  const usedAccount = Boolean(editing?.hasBeenUsed);
  const selectionLocked = isSubmitting || refreshing;
  return <Dialog open={open} disablePointerDismissal onOpenChange={(next, details) => {
    if (selectionLocked) { details.cancel(); return; }
    onOpenChange(next);
  }}>
    <DialogContent variant="form" className="md:max-w-lg" closeDisabled={selectionLocked} initialFocus={initialFocus} finalFocus={finalFocus}>
      <form className="flex min-h-0 flex-1 flex-col" onSubmit={onSubmit} noValidate>
        <DialogHeader>
          <DialogTitle>{editing ? `แก้ไข ${editing.name}` : "เพิ่มบัญชีการเงิน"}</DialogTitle>
          <DialogDescription>ยอดตั้งต้นใช้คำนวณยอดคงเหลือ แต่ไม่ถือเป็นรายรับ</DialogDescription>
        </DialogHeader>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4 pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))] [overflow-wrap:anywhere]">
            <FieldGroup>
              <Field data-invalid={Boolean(errors.name)} data-disabled={isSubmitting}>
                <FieldLabel htmlFor="accounts-name">ชื่อบัญชี</FieldLabel>
                <Input id="accounts-name" autoComplete="off" disabled={isSubmitting} aria-invalid={Boolean(errors.name)} aria-describedby={errors.name ? "accounts-name-error" : undefined} {...nameBinding} />
                <FieldError id="accounts-name-error" errors={[errors.name]} />
              </Field>
              <Field data-invalid={Boolean(errors.type)} data-disabled={isSubmitting}>
                <FieldTitle id="accounts-type-label">ประเภทบัญชี</FieldTitle>
                <ToggleGroup disabled={isSubmitting} aria-labelledby="accounts-type-label" aria-describedby={errors.type ? "accounts-type-error" : undefined} aria-invalid={Boolean(errors.type)} value={typeBinding.value ? [typeBinding.value] : []} onValueChange={(values) => typeBinding.onChange(values[0] ?? "")} onBlur={typeBinding.onBlur} variant="outline" className="flex-wrap">
                  <ToggleGroupItem ref={typeInputRef} value="cash">เงินสด</ToggleGroupItem>
                  <ToggleGroupItem value="bank">ธนาคาร</ToggleGroupItem>
                  <ToggleGroupItem value="e_wallet">กระเป๋าเงิน</ToggleGroupItem>
                </ToggleGroup>
                <FieldError id="accounts-type-error" errors={[errors.type]} />
              </Field>
              <Field data-invalid={Boolean(errors.openingBalance)} data-disabled={isSubmitting || usedAccount}>
                <FieldLabel htmlFor="accounts-balance">ยอดตั้งต้น (บาท)</FieldLabel>
                <Input id="accounts-balance" type="text" inputMode="decimal" disabled={isSubmitting || usedAccount} aria-invalid={Boolean(errors.openingBalance)} aria-describedby="accounts-balance-help accounts-balance-error" {...balanceBinding} />
                <FieldDescription id="accounts-balance-help">กรอกยอดบวก ศูนย์ หรือยอดติดลบได้; หลังมีธุรกรรมแล้วจะแก้ยอดตั้งต้นไม่ได้</FieldDescription>
                <FieldError id="accounts-balance-error" errors={[errors.openingBalance]} />
              </Field>
              <Field data-invalid={Boolean(errors.trackingStartDate)} data-disabled={isSubmitting || usedAccount}>
                <FieldLabel htmlFor="accounts-date">วันที่เริ่มติดตาม</FieldLabel>
                <DatePicker id="accounts-date" label="วันที่เริ่มติดตาม" disabled={isSubmitting || usedAccount} aria-invalid={Boolean(errors.trackingStartDate)} aria-describedby="accounts-date-help accounts-date-error"  {...dateBinding} />
                <FieldDescription id="accounts-date-help">{usedAccount ? "บัญชีนี้เคยมีธุรกรรมแล้ว จึงแก้ยอดตั้งต้นและวันที่เริ่มติดตามไม่ได้" : "หลังมีธุรกรรมแล้วจะแก้วันที่เริ่มติดตามไม่ได้"}</FieldDescription>
                {usedAccount && editing && <Link href={`/reconciliation?accountId=${editing.id}`} className={cn(buttonVariants({ variant: "link" }), "max-w-full self-start whitespace-normal [overflow-wrap:anywhere]")}>ปรับยอดบัญชีให้ตรงกับเงินจริง</Link>}
                <FieldError id="accounts-date-error" errors={[errors.trackingStartDate]} />
              </Field>
              {failure && (
                <Alert variant="destructive">
                  <AlertTitle>บันทึกบัญชีไม่สำเร็จ</AlertTitle>
                  <AlertDescription>
                    <p>{failure.message}</p>
                    {failure.requestId && <p>รหัสอ้างอิง: {failure.requestId}</p>}
                    {(failure.uncertain || (editing && !conflict)) && <Button type="button" variant="outline" className="mt-3" onClick={onRefresh} disabled={selectionLocked}>ตรวจสถานะบัญชี</Button>}
                  </AlertDescription>
                </Alert>
              )}
              {conflict && (
                <Alert>
                  <AlertTitle>ข้อมูลบัญชีล่าสุด</AlertTitle>
                  <AlertDescription>
                    <p>{conflict.name} · {typeNames[conflict.type]} · {formatMinorBaht(conflict.openingBalanceMinor)} · {formatLocalDate(conflict.trackingStartDate)}</p>
                    <Button type="button" variant="outline" className="mt-3" disabled={selectionLocked} onClick={onLoadConflict}>โหลดข้อมูลล่าสุด</Button>
                  </AlertDescription>
                </Alert>
              )}
              {open && notice && <p role="status" className="text-sm">{notice}</p>}
            </FieldGroup>
        </div>
        <DialogFooter>
          <DialogClose render={<Button type="button" variant="outline" disabled={selectionLocked} />}>ปิด</DialogClose>
          <Button type="submit" disabled={selectionLocked || failure?.uncertain || Boolean(conflict)}>
            {isSubmitting && <Spinner aria-label="กำลังบันทึก" />}
            {editing ? "บันทึกการแก้ไข" : "เพิ่มบัญชี"}
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>;
}

type AccountDraftConfirmationProps = { open: boolean; onCancel: () => void; onDiscard: () => void };

export function AccountDraftConfirmation({ open, onCancel, onDiscard }: AccountDraftConfirmationProps) {
  const continueRef = useRef<HTMLButtonElement>(null);
  return <AlertDialog open={open} onOpenChange={(next) => { if (!next) onCancel(); }}>
    <AlertDialogContent initialFocus={continueRef} finalFocus={false}>
      <AlertDialogHeader>
        <AlertDialogTitle>ทิ้งข้อมูลที่กรอกไว้?</AlertDialogTitle>
        <AlertDialogDescription>มีข้อมูลที่ยังไม่ได้บันทึก หากทิ้งข้อมูลจะเริ่มฟอร์มที่เลือกใหม่</AlertDialogDescription>
      </AlertDialogHeader>
      <AlertDialogFooter>
        <AlertDialogCancel ref={continueRef}>กรอกต่อ</AlertDialogCancel>
        <AlertDialogAction variant="destructive" onClick={onDiscard}>ทิ้งข้อมูล</AlertDialogAction>
      </AlertDialogFooter>
    </AlertDialogContent>
  </AlertDialog>;
}
