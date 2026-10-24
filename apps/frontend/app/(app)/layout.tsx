import { redirect } from "next/navigation";
import type { ReactNode } from "react";

import { RouteUnavailable } from "@/components/errors/route-unavailable";
import { AppShell } from "@/components/shells/app-shell";
import { LogoutButton } from "@/features/auth/client";
import {
  classifyProtectedSessionFailure,
  readCurrentSession,
} from "@/features/auth/server";
import { accountGateDestination } from "@/features/onboarding/server";
import { readAccounts } from "@/features/accounts/server";
import { ExpenseIntentProvider, IncomeIntentProvider, TransferIntentProvider, TransactionLifecycleProvider, ReconciliationProvider } from "@/features/transactions/server";

type ProtectedLayoutProps = {
  children: ReactNode;
};

export default async function ProtectedLayout({
  children,
}: ProtectedLayoutProps) {
  let session;
  let destination;
  try {
    session = await readCurrentSession();
    destination = accountGateDestination("app", await readAccounts());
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

  return (
    <AppShell
      actions={<LogoutButton />}
      username={session.username}
      email={session.email}
    >
      <IncomeIntentProvider><ExpenseIntentProvider><TransferIntentProvider><TransactionLifecycleProvider><ReconciliationProvider>{children}</ReconciliationProvider></TransactionLifecycleProvider></TransferIntentProvider></ExpenseIntentProvider></IncomeIntentProvider>
    </AppShell>
  );
}
