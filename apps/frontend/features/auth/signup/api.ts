"use client";

import type {
  SignUpAvailabilityResponse,
  SignUpRequest,
  SignUpResponse,
} from "@/lib/api/generated/auth";
import {
  requestBrowserJSON,
  type BrowserJSONRequest,
} from "@/lib/api/browser";

import type { SignUpFormValues } from "./schema";

export type SignUpBrowserTransport = {
  requestJSON<T>(
    path: string,
    request: BrowserJSONRequest<T>,
  ): Promise<T>;
};

const defaultTransport: SignUpBrowserTransport = {
  requestJSON: requestBrowserJSON,
};

function isSignUpAvailabilityResponse(
  value: unknown,
): value is SignUpAvailabilityResponse {
  return (
    typeof value === "object" &&
    value !== null &&
    "enabled" in value &&
    typeof value.enabled === "boolean"
  );
}

function isSignUpResponse(value: unknown): value is SignUpResponse {
  return (
    typeof value === "object" &&
    value !== null &&
    "username" in value &&
    typeof value.username === "string" &&
    "email" in value &&
    typeof value.email === "string"
  );
}

export function readSignUpAvailability(
  transport: SignUpBrowserTransport = defaultTransport,
): Promise<SignUpAvailabilityResponse> {
  return transport.requestJSON("/api/auth/sign-up", {
    method: "GET",
    session: "public",
    validate: isSignUpAvailabilityResponse,
  });
}

export function submitSignUp(
  values: SignUpFormValues,
  transport: SignUpBrowserTransport = defaultTransport,
): Promise<SignUpResponse> {
  const body: SignUpRequest = {
    username: values.username,
    email: values.email,
    password: values.password,
  };
  return transport.requestJSON("/api/auth/sign-up", {
    method: "POST",
    session: "public",
    body,
    validate: isSignUpResponse,
  });
}
