"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useState } from "react";
import { useForm } from "react-hook-form";
import type { z } from "zod";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { clearBrowserSessionState } from "@/lib/api/browser";
import { isAPIError } from "@/lib/api/error";
import { presentAPIError } from "@/lib/api/error-presenter";

import { submitPasswordChange } from "./api";
import {
  changePasswordFormSchema,
  type ChangePasswordFormValues,
} from "./schema";

type ChangePasswordFormInput = z.input<typeof changePasswordFormSchema>;

export function ChangePasswordForm({
  submit = submitPasswordChange,
  navigate = (path) => window.location.replace(path),
}: {
  submit?: (values: ChangePasswordFormValues) => Promise<void>;
  navigate?: (path: string) => void;
}) {
  const [failure, setFailure] = useState<{ requestId?: string }>();
  const {
    register,
    handleSubmit,
    resetField,
    setError,
    setFocus,
    formState: { errors, isSubmitting },
  } = useForm<ChangePasswordFormInput, unknown, ChangePasswordFormValues>({
    resolver: zodResolver(changePasswordFormSchema),
    defaultValues: { password: "" },
  });

  const onSubmit = async (values: ChangePasswordFormValues) => {
    setFailure(undefined);
    try {
      await submit(values);
      clearBrowserSessionState();
      resetField("password", { defaultValue: "" });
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
        setFocus("password");
        return;
      }
      const presented = presentAPIError(error);
      setFailure({ requestId: presented.requestId });
    }
  };

  return (
    <form onSubmit={handleSubmit(onSubmit)} noValidate>
      <FieldGroup>
        <Field data-invalid={Boolean(errors.password)}>
          <FieldLabel htmlFor="settings-new-password">รหัสผ่านใหม่</FieldLabel>
          <Input
            id="settings-new-password"
            type="password"
            autoComplete="new-password"
            aria-invalid={Boolean(errors.password)}
            aria-describedby={
              errors.password
                ? "settings-new-password-help settings-new-password-error"
                : "settings-new-password-help"
            }
            {...register("password")}
          />
          <FieldDescription id="settings-new-password-help">
            ใช้ Unicode และช่องว่างได้ ความยาว 12–128 ตัวอักษร
          </FieldDescription>
          <FieldError
            id="settings-new-password-error"
            errors={[errors.password]}
          />
        </Field>

        {failure && (
          <Alert variant="destructive">
            <AlertTitle>ยังยืนยันผลการเปลี่ยนรหัสผ่านไม่ได้</AlertTitle>
            <AlertDescription>
              <p>
                กรุณาตรวจสอบการเชื่อมต่อ แล้วเข้าสู่ระบบใหม่ก่อนลองอีกครั้ง
              </p>
              {failure.requestId && (
                <p>รหัสอ้างอิง: {failure.requestId}</p>
              )}
            </AlertDescription>
          </Alert>
        )}

        <Button type="submit" disabled={isSubmitting}>
          {isSubmitting && <Spinner aria-label="กำลังเปลี่ยนรหัสผ่าน" />}
          {isSubmitting ? "กำลังเปลี่ยนรหัสผ่าน" : "เปลี่ยนรหัสผ่าน"}
        </Button>
      </FieldGroup>
    </form>
  );
}
