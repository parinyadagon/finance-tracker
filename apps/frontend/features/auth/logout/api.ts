"use client";

import {
  requestBrowserVoid,
  type BrowserVoidRequest,
} from "@/lib/api/browser";

export type LogoutBrowserTransport = {
  requestVoid(path: string, request: BrowserVoidRequest): Promise<void>;
};

const defaultTransport: LogoutBrowserTransport = {
  requestVoid: requestBrowserVoid,
};

export function submitLogout(
  transport: LogoutBrowserTransport = defaultTransport,
): Promise<void> {
  return transport.requestVoid("/api/auth/logout", {
    method: "POST",
    session: "required",
  });
}
