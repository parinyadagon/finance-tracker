type AccountIdentity = { id: string };

export function accountGateDestination(
  route: "app" | "onboarding",
  accounts: ReadonlyArray<AccountIdentity>,
): "/" | "/onboarding" | undefined {
  if (route === "app" && accounts.length === 0) return "/onboarding";
  if (route === "onboarding" && accounts.length > 0) return "/";
  return undefined;
}
