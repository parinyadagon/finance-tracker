"use client";

import type { ChangePasswordRequest } from "@/lib/api/generated/auth";
import {
  requestBrowserVoid,
  type BrowserVoidRequest,
} from "@/lib/api/browser";

import type { ChangePasswordFormValues } from "./schema";

export type ChangePasswordBrowserTransport = {
  requestVoid(path: string, request: BrowserVoidRequest): Promise<void>;
};

const defaultTransport: ChangePasswordBrowserTransport = {
  requestVoid: requestBrowserVoid,
};

export function submitPasswordChange(
  values: ChangePasswordFormValues,
  transport: ChangePasswordBrowserTransport = defaultTransport,
): Promise<void> {
  const body: ChangePasswordRequest = { password: values.password };
  return transport.requestVoid("/api/auth/change-password", {
    method: "POST",
    session: "required",
    body,
  });
}
