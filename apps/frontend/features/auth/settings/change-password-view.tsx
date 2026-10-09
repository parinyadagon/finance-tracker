"use client";

import type { ComponentProps } from "react";
import { Button } from "@/components/ui/button";
import { ChangePasswordDialog, PasswordChangeFailure } from "./change-password-dialog";

type ChangePasswordViewActions = { onOpen: () => void };

export function ChangePasswordView({ open, onOpenChange, pending, passwordBinding, error, failure, onSubmit, initialFocus, finalFocus, onOpen }:
  ComponentProps<typeof ChangePasswordDialog> & ChangePasswordViewActions) {
  return <>
    <Button ref={finalFocus} type="button" variant="outline" onClick={onOpen}>เปลี่ยนรหัสผ่าน</Button>
    {!open && failure && <PasswordChangeFailure failure={failure} />}
    <ChangePasswordDialog open={open} onOpenChange={onOpenChange} pending={pending} passwordBinding={passwordBinding}
      error={error} failure={failure} onSubmit={onSubmit} initialFocus={initialFocus} finalFocus={finalFocus} />
  </>;
}
