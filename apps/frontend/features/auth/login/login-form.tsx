"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useState } from "react";
import { useForm } from "react-hook-form";
import type { z } from "zod";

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
import { clearBrowserSessionState } from "@/lib/api/browser";
import { isAPIError } from "@/lib/api/error";
import { presentAPIError } from "@/lib/api/error-presenter";

import { submitLogin } from "./api";
import { loginFormSchema, type LoginFormValues } from "./schema";

type LoginFormInput = z.input<typeof loginFormSchema>;
type SubmitLogin = (values: LoginFormValues) => Promise<{
  username: string;
  email: string;
}>;

export function LoginForm({
  submit = submitLogin,
  navigate = (path) => window.location.replace(path),
}: {
  submit?: SubmitLogin;
  navigate?: (path: string) => void;
}) {
  const [failure, setFailure] = useState<{
    title: string;
    message: string;
    requestId?: string;
  }>();
  const {
    register,
    handleSubmit,
    resetField,
    setFocus,
    formState: { errors, isSubmitting },
  } = useForm<LoginFormInput, unknown, LoginFormValues>({
    resolver: zodResolver(loginFormSchema),
    defaultValues: { identifier: "", password: "" },
  });

  const onSubmit = async (values: LoginFormValues) => {
    setFailure(undefined);
    try {
      await submit(values);
      clearBrowserSessionState();
      navigate("/onboarding");
    } catch (error) {
      resetField("password", { defaultValue: "" });
      const presented = presentAPIError(error);
      const rateLimited =
        isAPIError(error) &&
        error.kind === "http" &&
        (error.code === "RATE_LIMITED" || error.status === 429);
      setFailure({
        title: rateLimited
          ? "เข้าสู่ระบบได้อีกครั้งในภายหลัง"
          : "เข้าสู่ระบบไม่สำเร็จ",
        message: presented.message,
        requestId: presented.requestId,
      });
      setFocus("password");
    }
  };

  return (
    <form onSubmit={handleSubmit(onSubmit)} noValidate>
      <FieldGroup>
        <Field data-invalid={Boolean(errors.identifier)}>
          <FieldLabel htmlFor="login-identifier">
            อีเมลหรือชื่อผู้ใช้
          </FieldLabel>
          <Input
            id="login-identifier"
            autoComplete="username"
            aria-invalid={Boolean(errors.identifier)}
            {...register("identifier")}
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
            {...register("password")}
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
