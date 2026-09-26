import { describe, expect, it } from "vitest";

import { formatMinorBaht, minorToBahtInput, formatLocalDate, formatBangkokInstant } from "./adapters";

describe("account money and date adapters", () => {
  it("formats signed int64 minor units exactly and keeps a local date stable", () => {
    expect(formatMinorBaht("-9223372036854775808")).toBe("−฿92,233,720,368,547,758.08");
    expect(formatMinorBaht("0")).toBe("฿0.00");
    expect(minorToBahtInput("-125075")).toBe("-1250.75");
    expect(formatLocalDate("2026-09-24")).toBe("24/09/2026");
  });

  it("renders an instant in Bangkok across a UTC day boundary", () => {
    expect(formatBangkokInstant("2026-09-30T18:30:00Z")).toBe("01/10/2026 01:30");
    expect(() => formatBangkokInstant("2026-09-30T18:30:00")).toThrow();
  });
});
