"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useRef, useState } from "react";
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

import { submitSignUp } from "./api";
import {
  signUpFormSchema,
  type SignUpFormValues,
} from "./schema";

type SignUpFormInput = z.input<typeof signUpFormSchema>;
type SubmitSignUp = (values: SignUpFormValues) => Promise<{
  username: string;
  email: string;
}>;

const fieldMessages: Record<string, Record<string, string>> = {
  username: {
    invalid: "ชื่อผู้ใช้ไม่ถูกต้อง",
    duplicate: "ชื่อผู้ใช้นี้ถูกใช้แล้ว",
  },
  email: {
    invalid: "อีเมลไม่ถูกต้อง",
    duplicate: "อีเมลนี้ถูกใช้แล้ว",
  },
  password: { invalid: "รหัสผ่านไม่ถูกต้อง" },
};

export function SignUpForm({
  submit = submitSignUp,
  navigate = (path) => window.location.replace(path),
}: {
  submit?: SubmitSignUp;
  navigate?: (path: string) => void;
}) {
  const submitting = useRef(false);
  const [failure, setFailure] = useState<{
    message: string;
    retryable: boolean;
    requestId?: string;
  }>();
  const {
    register,
    handleSubmit,
    setError,
    setFocus,
    formState: { errors, isSubmitting },
  } = useForm<SignUpFormInput, unknown, SignUpFormValues>({
    resolver: zodResolver(signUpFormSchema),
    defaultValues: {
      username: "",
      email: "",
      password: "",
      confirmPassword: "",
    },
  });

  const onSubmit = async (values: SignUpFormValues) => {
    if (submitting.current) return;
    submitting.current = true;
    setFailure(undefined);
    try {
      await submit(values);
      clearBrowserSessionState();
      navigate("/onboarding");
    } catch (error) {
      if (isAPIError(error) && error.kind === "http") {
        const fieldNames = ["username", "email", "password"] as const;
        let firstInvalid: (typeof fieldNames)[number] | undefined;
        for (const field of fieldNames) {
          const codes = error.fieldErrors[field] ?? [];
          if (codes.length === 0) continue;
          firstInvalid ??= field;
          setError(field, {
            type: "server",
            message:
              codes.map((code) => fieldMessages[field]?.[code]).find(Boolean) ??
              "ข้อมูลไม่ถูกต้อง",
          });
        }
        if (firstInvalid) {
          setFocus(firstInvalid);
          return;
        }
      }
      const presented = presentAPIError(error);
      setFailure({
        message:
          isAPIError(error) &&
          error.kind === "http" &&
          error.code === "SIGNUP_DISABLED"
            ? "ขณะนี้ปิดรับสมัครบัญชีใหม่"
            : presented.message,
        retryable: presented.retryable,
        requestId: presented.requestId,
      });
    } finally {
      submitting.current = false;
    }
  };

  const submitHandler = handleSubmit(onSubmit);

  return (
    <form onSubmit={submitHandler} noValidate>
      <FieldGroup>
        <Field data-invalid={Boolean(errors.username)}>
          <FieldLabel htmlFor="signup-username">ชื่อผู้ใช้</FieldLabel>
          <Input
            id="signup-username"
            autoComplete="username"
            aria-invalid={Boolean(errors.username)}
            {...register("username")}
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
            {...register("email")}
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
            {...register("password")}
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
            {...register("confirmPassword")}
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
                  onClick={() => void submitHandler()}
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
