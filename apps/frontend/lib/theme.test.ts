import { describe, expect, it } from "vitest";

import {
  parseThemePreference,
  serializeThemeCookie,
} from "./theme";

describe("theme preference", () => {
  it.each(["light", "dark", "system"] as const)(
    "accepts %s as a stored preference",
    (value) => {
      expect(parseThemePreference(value)).toBe(value);
    },
  );

  it.each([undefined, "", "sepia", "DARK"])(
    "falls back to system for %s",
    (value) => {
      expect(parseThemePreference(value)).toBe("system");
    },
  );

  it("serializes the one-year browser cookie without exposing it cross-site", () => {
    expect(serializeThemeCookie("dark", false)).toBe(
      "finance_theme=dark; Max-Age=31536000; Path=/; SameSite=Strict",
    );
    expect(serializeThemeCookie("light", true)).toBe(
      "finance_theme=light; Max-Age=31536000; Path=/; SameSite=Strict; Secure",
    );
  });
});
