"use client";

import { validate as isSignUpAvailabilityResponse } from "@/lib/api/generated/validators/sign-up-availability.mjs";
import { validate as isSignUpResponse } from "@/lib/api/generated/validators/sign-up-response.mjs";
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
