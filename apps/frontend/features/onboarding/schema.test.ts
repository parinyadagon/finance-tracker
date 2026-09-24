import { describe, expect, it } from "vitest";

import { onboardingFormSchema } from "./schema";

describe("onboardingFormSchema", () => {
  const valid = {
    name: "  เงินสด  ",
    type: "cash",
    openingBalance: "-1,250.75",
    trackingStartDate: "2026-09-24",
  };

  it("normalizes the name and converts signed THB to a minor-unit string", () => {
    expect(onboardingFormSchema.parse(valid)).toEqual({
      name: "เงินสด",
      type: "cash",
      openingBalanceMinor: "-125075",
      trackingStartDate: "2026-09-24",
    });
  });

  it.each(["", "  ", "ก".repeat(81), "bad\0name"])(
    "rejects invalid account name %j",
    (name) => {
      expect(onboardingFormSchema.safeParse({ ...valid, name }).success).toBe(false);
    },
  );

  it.each(["card", "", "Cash"])("rejects account type %j", (type) => {
    expect(onboardingFormSchema.safeParse({ ...valid, type }).success).toBe(false);
  });

  it.each(["1.001", "1e3", "1,2", "92233720368547758.08", "-"])(
    "rejects invalid or overflowing money %j",
    (openingBalance) => {
      expect(
        onboardingFormSchema.safeParse({ ...valid, openingBalance }).success,
      ).toBe(false);
    },
  );

  it("accepts signed int64 limits and zero without floating point rounding", () => {
    expect(onboardingFormSchema.parse({ ...valid, openingBalance: "92233720368547758.07" }).openingBalanceMinor).toBe("9223372036854775807");
    expect(onboardingFormSchema.parse({ ...valid, openingBalance: "-92233720368547758.08" }).openingBalanceMinor).toBe("-9223372036854775808");
    expect(onboardingFormSchema.parse({ ...valid, openingBalance: "-0.00" }).openingBalanceMinor).toBe("0");
  });

  it.each(["2026-02-29", "2026-9-24", "0000-01-01", "2026-13-01"])(
    "rejects invalid ISO date %j",
    (trackingStartDate) => {
      expect(
        onboardingFormSchema.safeParse({ ...valid, trackingStartDate }).success,
      ).toBe(false);
    },
  );
});
