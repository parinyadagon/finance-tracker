"use client";

import type { SubmitEventHandler } from "react";
import type { FieldErrors, UseFormRegisterReturn } from "react-hook-form";
import type { LoginFormInput } from "./schema";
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

type LoginFieldBindings = { [Field in keyof LoginFormInput]: UseFormRegisterReturn<Field> };

type LoginFailure = { title: string; message: string; requestId?: string };

type LoginFormViewProps = {
  fields: LoginFieldBindings;
  errors: FieldErrors<LoginFormInput>;
  isSubmitting: boolean;
  failure?: LoginFailure;
  onSubmit: SubmitEventHandler<HTMLFormElement>;
};

export function LoginFormView({ fields, errors, isSubmitting, failure, onSubmit }: LoginFormViewProps) {
  return (
    <form onSubmit={onSubmit} noValidate>
      <FieldGroup>
        <Field data-invalid={Boolean(errors.identifier)}>
          <FieldLabel htmlFor="login-identifier">
            อีเมลหรือชื่อผู้ใช้
          </FieldLabel>
          <Input
            id="login-identifier"
            autoComplete="username"
            aria-invalid={Boolean(errors.identifier)}
            {...fields.identifier}
          />
          <FieldError errors={[errors.identifier]} />
        </Field>
        <Field data-invalid={Boolean(errors.password)}>
          <FieldLabel htmlFor="login-password">รหัสผ่าน</FieldLabel>
          <Input
            id="login-password"
            type="password"
            autoComplete="current-password"
            aria-invalid={Boolean(errors.password)}
            {...fields.password}
          />
          <FieldError errors={[errors.password]} />
        </Field>

        {failure && (
          <Alert variant="destructive">
            <AlertTitle>{failure.title}</AlertTitle>
            <AlertDescription>
              <p>{failure.message}</p>
              {failure.requestId && <p>รหัสอ้างอิง: {failure.requestId}</p>}
            </AlertDescription>
          </Alert>
        )}

        <Button className="w-full" type="submit" disabled={isSubmitting}>
          {isSubmitting && <Spinner aria-label="กำลังเข้าสู่ระบบ" />}
          {isSubmitting ? "กำลังเข้าสู่ระบบ" : "เข้าสู่ระบบ"}
        </Button>
      </FieldGroup>
    </form>
  );
}
