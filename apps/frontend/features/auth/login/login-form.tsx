"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useState } from "react";
import { useForm } from "react-hook-form";

import { clearBrowserSessionState } from "@/lib/api/browser";
import { isAPIError } from "@/lib/api/error";
import { presentAPIError } from "@/lib/api/error-presenter";

import { submitLogin } from "./api";
import { loginFormSchema, type LoginFormInput, type LoginFormValues } from "./schema";
import { LoginFormView } from "./login-form-view";

type LoginResponse = {
  username: string;
  email: string;
};

type SubmitLogin = (values: LoginFormValues) => Promise<LoginResponse>;

type LoginFormProps = {
  submit?: SubmitLogin;
  navigate?: (path: string) => void;
};

type LoginFailure = {
    title: string;
    message: string;
    requestId?: string;
  };

export function LoginForm({
  submit = submitLogin,
  navigate = (path) => window.location.replace(path),
}: LoginFormProps) {
  const [failure, setFailure] = useState<LoginFailure>();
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

  return <LoginFormView fields={{ identifier: register("identifier"), password: register("password") }}
    errors={errors} isSubmitting={isSubmitting} failure={failure} onSubmit={handleSubmit(onSubmit)} />;
}
