"use client";

import type { LoginRequest, LoginResponse } from "@/lib/api/generated/auth";
import {
  requestBrowserJSON,
  type BrowserJSONRequest,
} from "@/lib/api/browser";

import type { LoginFormValues } from "./schema";

export type LoginBrowserTransport = {
  requestJSON<T>(path: string, request: BrowserJSONRequest<T>): Promise<T>;
};

const defaultTransport: LoginBrowserTransport = {
  requestJSON: requestBrowserJSON,
};

function isLoginResponse(value: unknown): value is LoginResponse {
  return (
    typeof value === "object" &&
    value !== null &&
    "username" in value &&
    typeof value.username === "string" &&
    "email" in value &&
    typeof value.email === "string"
  );
}

export function submitLogin(
  values: LoginFormValues,
  transport: LoginBrowserTransport = defaultTransport,
): Promise<LoginResponse> {
  const body: LoginRequest = {
    identifier: values.identifier,
    password: values.password,
  };
  return transport.requestJSON("/api/auth/login", {
    method: "POST",
    session: "public",
    body,
    validate: isLoginResponse,
  });
}
