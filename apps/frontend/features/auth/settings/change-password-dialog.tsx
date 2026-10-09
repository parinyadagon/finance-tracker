"use client";

import type { ComponentProps, RefObject } from "react";
import type { FieldError as FormFieldError } from "react-hook-form";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";

type Failure = { requestId?: string };

type PasswordChangeFailureProps = { failure: Failure };

export function PasswordChangeFailure({ failure }: PasswordChangeFailureProps) {
  return <Alert variant="destructive">
    <AlertTitle>ยังยืนยันผลการเปลี่ยนรหัสผ่านไม่ได้</AlertTitle>
    <AlertDescription><p>กรุณาตรวจสอบการเชื่อมต่อ แล้วเข้าสู่ระบบใหม่ก่อนลองอีกครั้ง</p>
      {failure.requestId && <p>รหัสอ้างอิง: {failure.requestId}</p>}
    </AlertDescription>
  </Alert>;
}

type ChangePasswordDialogProps = {
  open: boolean; onOpenChange: (open: boolean) => void; pending: boolean;
  passwordBinding: ComponentProps<typeof Input>; error?: FormFieldError; failure?: Failure;
  onSubmit: ComponentProps<"form">["onSubmit"];
  initialFocus: RefObject<HTMLInputElement | null>; finalFocus: RefObject<HTMLButtonElement | null>;
};

export function ChangePasswordDialog({ open, onOpenChange, pending, passwordBinding, error, failure, onSubmit, initialFocus, finalFocus }: ChangePasswordDialogProps) {
  return <Dialog open={open} disablePointerDismissal onOpenChange={(next, details) => {
    if (pending) { details.cancel(); return; }
    onOpenChange(next);
  }}>
    <DialogContent variant="form" className="md:max-w-md" closeDisabled={pending} initialFocus={initialFocus} finalFocus={finalFocus}>
      <form className="flex min-h-0 flex-1 flex-col" onSubmit={onSubmit} noValidate>
        <DialogHeader>
          <DialogTitle>เปลี่ยนรหัสผ่าน</DialogTitle>
          <DialogDescription>หลังเปลี่ยนสำเร็จ ทุก session จะสิ้นสุดและต้องเข้าสู่ระบบใหม่</DialogDescription>
        </DialogHeader>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4 pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))]">
          <FieldGroup>
            <Field data-invalid={Boolean(error)} data-disabled={pending}>
              <FieldLabel htmlFor="settings-new-password">รหัสผ่านใหม่</FieldLabel>
              <Input id="settings-new-password" type="password" autoComplete="new-password" {...passwordBinding} disabled={pending}
                aria-invalid={Boolean(error)} aria-describedby={error ? "settings-new-password-help settings-new-password-error" : "settings-new-password-help"} />
              <FieldDescription id="settings-new-password-help">ใช้ Unicode และช่องว่างได้ ความยาว 12–128 ตัวอักษร</FieldDescription>
              <FieldError id="settings-new-password-error" errors={[error]} />
            </Field>
            {failure && <PasswordChangeFailure failure={failure} />}
          </FieldGroup>
        </div>
        <DialogFooter>
          <DialogClose render={<Button type="button" variant="outline" disabled={pending} />}>ปิด</DialogClose>
          <Button type="submit" disabled={pending}>
            {pending && <Spinner aria-label="กำลังเปลี่ยนรหัสผ่าน" />}
            {pending ? "กำลังเปลี่ยนรหัสผ่าน" : "เปลี่ยนรหัสผ่าน"}
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>;
}
