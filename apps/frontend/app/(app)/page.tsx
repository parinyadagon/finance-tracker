import { redirect } from "next/navigation";

import { RouteUnavailable } from "@/components/errors/route-unavailable";
import { classifyProtectedSessionFailure } from "@/features/auth/server";
import { currentBangkokMonth, DashboardContent } from "@/features/reporting/server";
import { readManagedAccounts } from "@/features/accounts/server";

export default async function HomePage() {
  let accounts;
  try {
    accounts = await readManagedAccounts();
  } catch (error) {
    const failure = classifyProtectedSessionFailure(error);
    if (failure.kind === "redirect-login") redirect("/login");
    if (failure.kind === "unavailable") return <RouteUnavailable requestId={failure.requestId} />;
    throw error;
  }
  return <DashboardContent management={accounts} month={currentBangkokMonth()} />;
}
