import { describe, expect, it } from "vitest";

import { accountGateDestination } from "./account-gate";

describe("account gate", () => {
  it("routes users without accounts to onboarding", () => {
    expect(accountGateDestination("app", [])).toBe("/onboarding");
  });

  it("routes users with accounts away from onboarding", () => {
    expect(accountGateDestination("onboarding", [{ id: "account-1" }])).toBe("/");
  });

  it("leaves the user on the correct route", () => {
    expect(accountGateDestination("app", [{ id: "account-1" }])).toBeUndefined();
    expect(accountGateDestination("onboarding", [])).toBeUndefined();
  });
});
