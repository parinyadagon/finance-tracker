import { expect } from "@playwright/test";
import type { ManagedAccountResponse } from "@/lib/api/generated/ledger";

export type LiteralAccount = Pick<ManagedAccountResponse, "id" | "balanceMinor" | "version" | "archived">;

export function compareLiteralAccounts(expected: readonly LiteralAccount[], actual: readonly LiteralAccount[]): boolean {
  return expected.length === actual.length && expected.every((wanted) => actual.some((received) =>
    received.id === wanted.id && received.balanceMinor === wanted.balanceMinor && received.version === wanted.version && received.archived === wanted.archived));
}

export function assertLiteralAccounts(expected: readonly LiteralAccount[], actual: readonly LiteralAccount[]) {
  expect(compareLiteralAccounts(expected, actual)).toBe(true);
}

export function verifyOracleControls() {
  const literal = [{ id: "positive", balanceMinor: "1000", version: 1, archived: false }, { id: "negative", balanceMinor: "-500", version: 2, archived: true }];
  expect(compareLiteralAccounts(literal, literal)).toBe(true);
  expect(compareLiteralAccounts(literal, [{ ...literal[0], balanceMinor: "1001" }, literal[1]])).toBe(false);
  expect(compareLiteralAccounts(literal, [{ ...literal[0], balanceMinor: "-500" }, { ...literal[1], balanceMinor: "1000" }])).toBe(false);
  expect(compareLiteralAccounts(literal, [])).toBe(false);
}
