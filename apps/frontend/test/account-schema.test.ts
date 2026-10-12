// @vitest-environment node
import { describe, expect, it } from "vitest";
import { isAccountList, isAccountSummary } from "@/lib/api/account";
import { accountListFixtures, directAccountFixtures, jsonAccountFixtures } from "@/tools/account-schema-fixtures.mjs";

describe("Account response acceptance contract", () => {
  it.each([...jsonAccountFixtures, ...directAccountFixtures()])("retains summary admission: $name", ({ value, accepted }) => {
    expect(isAccountSummary(value)).toBe(accepted);
  });
  it.each(accountListFixtures())("retains list admission: $name", ({ value, accepted }) => {
    expect(isAccountList(value)).toBe(accepted);
  });
  it.each([...jsonAccountFixtures, ...directAccountFixtures()])("preserves properties and prototype: $name", ({ value, accepted }) => {
    if (value !== null && typeof value === "object") {
      const before = Object.getOwnPropertyDescriptors(value);
      const prototype = Object.getPrototypeOf(value);
      expect(isAccountSummary(value)).toBe(accepted);
      expect(Object.getOwnPropertyDescriptors(value)).toEqual(before);
      expect(Object.getPrototypeOf(value)).toBe(prototype);
    }
  });
});
