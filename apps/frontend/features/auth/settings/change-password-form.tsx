"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useEffect, useRef, useState } from "react";
import { useForm } from "react-hook-form";
import type { z } from "zod";

import { ChangePasswordView } from "./change-password-view";
import { clearBrowserSessionState } from "@/lib/api/browser";
import { isAPIError } from "@/lib/api/error";
import { presentAPIError } from "@/lib/api/error-presenter";

import { submitPasswordChange } from "./api";
import {
  changePasswordFormSchema,
  type ChangePasswordFormValues,
} from "./schema";

type ChangePasswordFormInput = z.input<typeof changePasswordFormSchema>;

type ChangePasswordFormProps = {
  submit?: (values: ChangePasswordFormValues) => Promise<void>;
  navigate?: (path: string) => void;
};

type PasswordChangeFailureDetails = { requestId?: string };

export function ChangePasswordForm({
  submit = submitPasswordChange,
  navigate = (path) => window.location.replace(path),
}: ChangePasswordFormProps) {
  const [open, setOpen] = useState(false);
  const [focusError, setFocusError] = useState<object>();
  const inputRef = useRef<HTMLInputElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const mutationInFlight = useRef(false);
  const [failure, setFailure] = useState<PasswordChangeFailureDetails>();
  const {
    register,
    handleSubmit,
    resetField,
    setError,
    clearErrors,
    setFocus,
    formState: { errors, isSubmitting },
  } = useForm<ChangePasswordFormInput, unknown, ChangePasswordFormValues>({
    resolver: zodResolver(changePasswordFormSchema),
    defaultValues: { password: "" },
    shouldFocusError: false,
    reValidateMode: "onSubmit",
  });

  const registration = register("password");
  useEffect(() => { if (open && !isSubmitting && focusError) setFocus("password"); }, [open, isSubmitting, focusError, setFocus]);

  function changeOpen(next: boolean) {
    if (isSubmitting || mutationInFlight.current) return;
    if (!next) resetField("password", { defaultValue: "", keepError: true });
    setFocusError(undefined);
    setOpen(next);
  }

  const onSubmit = async (values: ChangePasswordFormValues) => {
    if (mutationInFlight.current) return;
    mutationInFlight.current = true;
    setFocusError(undefined);
    setFailure(undefined);
    try {
      await submit(values);
      clearBrowserSessionState();
      resetField("password", { defaultValue: "" });
      setOpen(false);
      navigate("/login");
    } catch (error) {
      if (
        isAPIError(error) &&
        error.kind === "http" &&
        (error.fieldErrors.password?.length ?? 0) > 0
      ) {
        setError("password", {
          type: "server",
          message: "รหัสผ่านต้องมีความยาว 12–128 ตัวอักษร",
        });
        setFocusError({});
        return;
      }
      const presented = presentAPIError(error);
      setFailure({ requestId: presented.requestId });
    } finally {
      mutationInFlight.current = false;
    }
  };

  return <ChangePasswordView onOpen={() => changeOpen(true)} open={open} onOpenChange={changeOpen} pending={isSubmitting} error={errors.password} failure={failure}
    initialFocus={inputRef} finalFocus={triggerRef}
    passwordBinding={{ ...registration, ref: (element) => { registration.ref(element); inputRef.current = element; }, onChange: (event) => { clearErrors("password"); void registration.onChange(event); } }}
    onSubmit={(event) => void handleSubmit(onSubmit, () => setFocusError({}))(event)} />;
}
