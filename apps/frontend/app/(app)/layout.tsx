import { redirect } from "next/navigation";
import type { ReactNode } from "react";

import { RouteUnavailable } from "@/components/errors/route-unavailable";
import { AppShell } from "@/components/shells/app-shell";
import { readCurrentSession } from "@/features/auth/api/server";
import { classifyProtectedSessionFailure } from "@/features/auth/route-boundary";

export default async function ProtectedLayout({
  children,
}: {
  children: ReactNode;
}) {
  let session;
  try {
    session = await readCurrentSession();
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

  return (
    <AppShell username={session.username} email={session.email}>
      {children}
    </AppShell>
  );
}
