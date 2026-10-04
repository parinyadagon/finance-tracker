import type { CompleteOnboardingRequest } from "@/lib/api/generated/ledger";
import { requestBrowserJSON, requestBrowserVoid } from "@/lib/api/browser";

import { isAccountSummary } from "@/lib/api/account";
export { readBrowserAccounts } from "@/features/accounts/client";

type BrowserTransport = {
  requestJSON: typeof requestBrowserJSON;
  requestVoid: typeof requestBrowserVoid;
};

const defaultTransport: BrowserTransport = { requestJSON: requestBrowserJSON, requestVoid: requestBrowserVoid };

export function prepareOnboarding(transport: BrowserTransport = defaultTransport) {
  return transport.requestVoid("/api/onboarding/prepare", { method: "POST", session: "required" });
}

export function completeOnboarding(values: CompleteOnboardingRequest, transport: BrowserTransport = defaultTransport) {
  return transport.requestJSON("/api/onboarding/complete", { method: "POST", session: "required", body: values, validate: isAccountSummary });
}
