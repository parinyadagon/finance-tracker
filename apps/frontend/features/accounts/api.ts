import type { CreateAccountRequest, UpdateAccountRequest } from "@/lib/api/generated/ledger";
import { isAccountList, isAccountSummary } from "@/lib/api/account";
import { requestBrowserJSON } from "@/lib/api/browser";

type AccountTransport = { requestJSON: typeof requestBrowserJSON };
const defaultTransport: AccountTransport = { requestJSON: requestBrowserJSON };

export function readBrowserAccounts(transport: AccountTransport = defaultTransport) {
  return transport.requestJSON("/api/accounts", { method: "GET", session: "required", validate: isAccountList });
}

export function createAccount(values: CreateAccountRequest, transport: AccountTransport = defaultTransport) {
  return transport.requestJSON("/api/accounts", { method: "POST", session: "required", body: values, validate: isAccountSummary });
}

export function updateAccount(id: string, values: UpdateAccountRequest, transport: AccountTransport = defaultTransport) {
  return transport.requestJSON(`/api/accounts/${encodeURIComponent(id)}`, { method: "PATCH", session: "required", body: values, validate: isAccountSummary });
}
