import type { AccountSummaryResponse } from "@/lib/api/generated/ledger";
import { validate as isAccountSummary } from "@/lib/api/generated/validators/account-summary.mjs";

export { isAccountSummary };

export function isAccountList(value: unknown): value is AccountSummaryResponse[] {
  return Array.isArray(value) && value.every(isAccountSummary);
}
