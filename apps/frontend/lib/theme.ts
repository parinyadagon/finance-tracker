export const THEME_COOKIE_NAME = "finance_theme";
export const THEME_COOKIE_MAX_AGE = 31_536_000;

export const themePreferences = ["light", "dark", "system"] as const;

export type ThemePreference = (typeof themePreferences)[number];

export function parseThemePreference(value: string | undefined): ThemePreference {
  return themePreferences.includes(value as ThemePreference)
    ? (value as ThemePreference)
    : "system";
}

export function serializeThemeCookie(
  theme: ThemePreference,
  secure: boolean,
): string {
  const attributes = [
    `${THEME_COOKIE_NAME}=${theme}`,
    `Max-Age=${THEME_COOKIE_MAX_AGE}`,
    "Path=/",
    "SameSite=Strict",
  ];

  if (secure) {
    attributes.push("Secure");
  }

  return attributes.join("; ");
}
