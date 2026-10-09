"use client";

import type { SubmitEventHandler } from "react";
import type { FieldErrors, UseFormRegisterReturn } from "react-hook-form";
import type { SignUpFormInput } from "./schema";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Field,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";

type SignUpFieldBindings = { [Field in keyof SignUpFormInput]: UseFormRegisterReturn<Field> };

type SignUpFailure = { message: string; retryable: boolean; requestId?: string };

type SignUpFormViewProps = {
  fields: SignUpFieldBindings;
  errors: FieldErrors<SignUpFormInput>;
  isSubmitting: boolean;
  failure?: SignUpFailure;
  onSubmit: SubmitEventHandler<HTMLFormElement>;
  onRetry: () => void;
};

export function SignUpFormView({ fields, errors, isSubmitting, failure, onSubmit, onRetry }: SignUpFormViewProps) {
  return (
    <form onSubmit={onSubmit} noValidate>
      <FieldGroup>
        <Field data-invalid={Boolean(errors.username)}>
          <FieldLabel htmlFor="signup-username">ชื่อผู้ใช้</FieldLabel>
          <Input
            id="signup-username"
            autoComplete="username"
            aria-invalid={Boolean(errors.username)}
            {...fields.username}
          />
          <FieldError errors={[errors.username]} />
        </Field>
        <Field data-invalid={Boolean(errors.email)}>
          <FieldLabel htmlFor="signup-email">อีเมล</FieldLabel>
          <Input
            id="signup-email"
            type="email"
            autoComplete="email"
            aria-invalid={Boolean(errors.email)}
            {...fields.email}
          />
          <FieldError errors={[errors.email]} />
        </Field>
        <Field data-invalid={Boolean(errors.password)}>
          <FieldLabel htmlFor="signup-password">รหัสผ่าน</FieldLabel>
          <Input
            id="signup-password"
            type="password"
            autoComplete="new-password"
            aria-invalid={Boolean(errors.password)}
            {...fields.password}
          />
          <FieldError errors={[errors.password]} />
        </Field>
        <Field data-invalid={Boolean(errors.confirmPassword)}>
          <FieldLabel htmlFor="signup-confirm-password">
            ยืนยันรหัสผ่าน
          </FieldLabel>
          <Input
            id="signup-confirm-password"
            type="password"
            autoComplete="new-password"
            aria-invalid={Boolean(errors.confirmPassword)}
            {...fields.confirmPassword}
          />
          <FieldError errors={[errors.confirmPassword]} />
        </Field>

        {failure && (
          <Alert variant="destructive">
            <AlertTitle>สมัครบัญชีไม่สำเร็จ</AlertTitle>
            <AlertDescription>
              <p>{failure.message}</p>
              {failure.requestId && <p>รหัสอ้างอิง: {failure.requestId}</p>}
              {failure.retryable && (
                <Button
                  className="mt-3"
                  type="button"
                  variant="outline"
                  onClick={onRetry}
                  disabled={isSubmitting}
                >
                  ลองอีกครั้ง
                </Button>
              )}
            </AlertDescription>
          </Alert>
        )}

        <Button className="w-full" type="submit" disabled={isSubmitting}>
          {isSubmitting && <Spinner aria-label="กำลังสร้างบัญชี" />}
          {isSubmitting ? "กำลังสร้างบัญชี" : "สร้างบัญชี"}
        </Button>
      </FieldGroup>
    </form>
  );
}
