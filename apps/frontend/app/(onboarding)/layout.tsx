import { redirect } from "next/navigation";
import type { ReactNode } from "react";

import { RouteUnavailable } from "@/components/errors/route-unavailable";
import { AuthShell } from "@/components/shells/auth-shell";
import { LogoutButton } from "@/features/auth/client";
import {
  classifyProtectedSessionFailure,
  readCurrentSession,
} from "@/features/auth/server";
import { accountGateDestination } from "@/features/onboarding/server";
import { readAccounts } from "@/features/accounts/server";

type OnboardingLayoutProps = {
  children: ReactNode;
};

export default async function OnboardingLayout({
  children,
}: OnboardingLayoutProps) {
  let destination;
  try {
    await readCurrentSession();
    destination = accountGateDestination("onboarding", await readAccounts());
  } catch (error) {
    const failure = classifyProtectedSessionFailure(error);
    if (failure.kind === "redirect-login") {
      redirect("/login");
    }
    if (failure.kind === "unavailable") {
      return <RouteUnavailable requestId={failure.requestId} />;
    }
    throw failure.error;
  }
  if (destination) redirect(destination);

  return <AuthShell actions={<LogoutButton />}>{children}</AuthShell>;
}
