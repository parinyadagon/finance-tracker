import type { AccountSummaryResponse } from "@/lib/api/generated/ledger";

export function isAccountSummary(value: unknown): value is AccountSummaryResponse {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const account = value as Record<string, unknown>;
  return typeof account.id === "string" && account.id.length > 0 &&
    typeof account.hasBeenUsed === "boolean" &&
    typeof account.name === "string" && account.name.length > 0 &&
    typeof account.type === "string" && ["cash", "bank", "e_wallet"].includes(account.type) &&
    typeof account.openingBalanceMinor === "string" && /^-?\d+$/.test(account.openingBalanceMinor) &&
    typeof account.balanceMinor === "string" && /^-?\d+$/.test(account.balanceMinor) &&
    typeof account.trackingStartDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(account.trackingStartDate) &&
    typeof account.version === "number" && Number.isInteger(account.version) && account.version > 0;
}

export function isAccountList(value: unknown): value is AccountSummaryResponse[] {
  return Array.isArray(value) && value.every(isAccountSummary);
}
