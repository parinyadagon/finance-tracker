import { expect, it } from "vitest";
import type { ManagedAccountResponse } from "@/lib/api/generated/ledger";
import { validate } from "@/lib/api/generated/validators/managed-account.mjs";

const flatAccount = {
  id: "account-contract", name: "บัญชี", type: "cash", openingBalanceMinor: "0",
  balanceMinor: "-100", trackingStartDate: "2026-10-12", version: 1,
  hasBeenUsed: false, archived: true,
} satisfies ManagedAccountResponse;

it("accepts the same flat managed account in TypeScript and the generated wire validator", () => {
  expect(validate(flatAccount)).toBe(true);
  expect(validate({ AccountSummaryResponse: flatAccount, archived: true })).toBe(false);
});
