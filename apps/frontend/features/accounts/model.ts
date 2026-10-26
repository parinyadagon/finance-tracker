import type { ManagedAccountResponse, ManagedAccountsResponse } from "@/lib/api/generated/ledger";

export type ManagedAccount = Readonly<ManagedAccountResponse>;
type ManagedAccountList = { accounts: readonly ManagedAccount[] };
export type AccountManagement = Readonly<Omit<ManagedAccountsResponse, "accounts"> & ManagedAccountList>;
export type AccountAction = "archive" | "unarchive" | "delete";
type Choice = { action: AccountAction; account: ManagedAccount; asOf: AccountManagement["asOf"] };
export type AccountChoice = Readonly<Choice>;
type PresentAccount = { kind: "present"; account: ManagedAccount };
type AbsentAccount = { kind: "absent" };
export type AccountObservation = PresentAccount | AbsentAccount;

export function observeAccount(snapshot: AccountManagement, id: string): AccountObservation {
  const account = snapshot.accounts.find((item) => item.id === id);
  return account ? { kind: "present", account } : { kind: "absent" };
}

export function sameAccount(left: ManagedAccount, right: ManagedAccount): boolean {
  return left.id === right.id && left.name === right.name && left.type === right.type &&
    left.openingBalanceMinor === right.openingBalanceMinor && left.balanceMinor === right.balanceMinor &&
    left.trackingStartDate === right.trackingStartDate && left.version === right.version &&
    left.hasBeenUsed === right.hasBeenUsed && left.archived === right.archived;
}
