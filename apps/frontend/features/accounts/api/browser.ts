import type { AccountVersionRequest, ArchiveAccountRequest, ArchivedAccountMetadataRequest, CreateAccountRequest, UpdateAccountRequest } from "@/lib/api/generated/ledger";
import { isAccountList, isAccountSummary, isManagedAccounts, isManagedSnapshot, safeAccount, safeManagedAccounts, safeManagedSnapshot } from "@/lib/api/account";
import { requestBrowserJSON, requestBrowserVoid } from "@/lib/api/browser";
import { APIError, isAPIError } from "@/lib/api/error";

type AccountVoidTransport = { requestVoid: typeof requestBrowserVoid };
type AccountTransport = { requestJSON: typeof requestBrowserJSON };
const defaultTransport: AccountTransport = { requestJSON: requestBrowserJSON };

export async function readBrowserManagedAccounts(transport: AccountTransport = defaultTransport) {
  return safeManagedAccounts(await transport.requestJSON("/api/accounts/management", { method: "GET", session: "required", validate: isManagedAccounts }));
}

async function managedMutation(id: string, operation: "archive" | "unarchive" | "archived-metadata", body: ArchiveAccountRequest | AccountVersionRequest | ArchivedAccountMetadataRequest, transport: AccountTransport) {
  try {
    const snapshot = await transport.requestJSON(`/api/accounts/${encodeURIComponent(id)}/${operation}`, {
      method: operation === "archived-metadata" ? "PATCH" : "POST", session: "required", body, validate: isManagedSnapshot,
    });
    if (snapshot.account.id !== id || snapshot.account.archived !== (operation !== "unarchive") || snapshot.account.version < body.version || snapshot.account.version > body.version + 1) throw APIError.protocol(200);
    return safeManagedSnapshot(snapshot);
  } catch (error) {
    if (isAPIError(error) && error.kind === "http" && error.currentAccount && error.currentAccount.id !== id) throw APIError.protocol(error.status);
    throw error;
  }
}

export function archiveAccount(id: string, values: ArchiveAccountRequest, transport: AccountTransport = defaultTransport) {
  return managedMutation(id, "archive", values, transport);
}
export function unarchiveAccount(id: string, values: AccountVersionRequest, transport: AccountTransport = defaultTransport) {
  return managedMutation(id, "unarchive", values, transport);
}
export function updateArchivedAccount(id: string, values: ArchivedAccountMetadataRequest, transport: AccountTransport = defaultTransport) {
  return managedMutation(id, "archived-metadata", values, transport);
}
export async function deleteAccount(id: string, values: AccountVersionRequest, transport: AccountVoidTransport = { requestVoid: requestBrowserVoid }) {
  try { await transport.requestVoid(`/api/accounts/${encodeURIComponent(id)}`, { method: "DELETE", session: "required", body: values }); }
  catch (error) {
    if (isAPIError(error) && error.kind === "http" && error.currentAccount && error.currentAccount.id !== id) throw APIError.protocol(error.status);
    throw error;
  }
}

export function readBrowserAccounts(transport: AccountTransport = defaultTransport) {
  return transport.requestJSON("/api/accounts", { method: "GET", session: "required", validate: isAccountList });
}

export async function createAccount(values: CreateAccountRequest, transport: AccountTransport = defaultTransport) {
  const account = await transport.requestJSON("/api/accounts", { method: "POST", session: "required", body: values, validate: isAccountSummary });
  if (account.version !== 1) throw APIError.protocol(201);
  return safeAccount(account);
}

export async function updateAccount(id: string, values: UpdateAccountRequest, transport: AccountTransport = defaultTransport) {
  try {
    const account = await transport.requestJSON(`/api/accounts/${encodeURIComponent(id)}`, { method: "PATCH", session: "required", body: values, validate: isAccountSummary });
    if (account.id !== id || account.version !== values.version + 1) throw APIError.protocol(200);
    return safeAccount(account);
  } catch (error) {
    if (isAPIError(error) && error.kind === "http" && error.currentAccount && error.currentAccount.id !== id) throw APIError.protocol(error.status);
    throw error;
  }
}
