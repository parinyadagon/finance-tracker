import type { AccountSummaryResponse, ManagedAccountResponse, ManagedAccountsResponse, ManagedAccountSnapshotResponse } from "@/lib/api/generated/ledger";
import { validate as isAccountSummary } from "@/lib/api/generated/validators/account-summary.mjs";
import { validate as isManagedAccount } from "@/lib/api/generated/validators/managed-account.mjs";
import { validate as isManagedAccounts } from "@/lib/api/generated/validators/managed-accounts.mjs";
import { validate as isManagedSnapshot } from "@/lib/api/generated/validators/managed-account-snapshot.mjs";

export { isAccountSummary };

export function isAccountList(value: unknown): value is AccountSummaryResponse[] {
  return Array.isArray(value) && value.every(isAccountSummary);
}

export function safeAccount(account: AccountSummaryResponse): AccountSummaryResponse {
  return { id: account.id, name: account.name, type: account.type, openingBalanceMinor: account.openingBalanceMinor,
    balanceMinor: account.balanceMinor, trackingStartDate: account.trackingStartDate, version: account.version, hasBeenUsed: account.hasBeenUsed };
}

export function safeManagedAccount(account: ManagedAccountResponse): ManagedAccountResponse {
  return { ...safeAccount(account), archived: account.archived };
}

export function safeManagedAccounts(snapshot: ManagedAccountsResponse): ManagedAccountsResponse {
  return { asOf: snapshot.asOf, accounts: snapshot.accounts.map(safeManagedAccount) };
}

export function safeManagedSnapshot(snapshot: ManagedAccountSnapshotResponse): ManagedAccountSnapshotResponse {
  return { asOf: snapshot.asOf, account: safeManagedAccount(snapshot.account) };
}

export { isManagedAccount, isManagedAccounts, isManagedSnapshot };
