"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useState } from "react";
import { useForm } from "react-hook-form";

import { clearBrowserSessionState } from "@/lib/api/browser";
import { isAPIError } from "@/lib/api/error";
import { presentAPIError } from "@/lib/api/error-presenter";

import { submitSignUp } from "./api";
import {
  signUpFormSchema,
  type SignUpFormInput,
  type SignUpFormValues,
} from "./schema";

import { SignUpFormView } from "./sign-up-form-view";

type SignUpResponse = {
  username: string;
  email: string;
};

type SubmitSignUp = (values: SignUpFormValues) => Promise<SignUpResponse>;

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

type SignUpFormProps = {
  submit?: SubmitSignUp;
  navigate?: (path: string) => void;
};

type SignUpFailure = {
    message: string;
    retryable: boolean;
    requestId?: string;
  };

export function SignUpForm({
  submit = submitSignUp,
  navigate = (path) => window.location.replace(path),
}: SignUpFormProps) {
  const [failure, setFailure] = useState<SignUpFailure>();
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
    }
  };

  const submitHandler = handleSubmit(onSubmit);

  return <SignUpFormView fields={{ username: register("username"), email: register("email"), password: register("password"), confirmPassword: register("confirmPassword") }}
    errors={errors} isSubmitting={isSubmitting} failure={failure} onSubmit={submitHandler} onRetry={() => void submitHandler()} />;
}
