import { redirect } from "next/navigation";

import { RouteUnavailable } from "@/components/errors/route-unavailable";
import { classifyProtectedSessionFailure } from "@/features/auth/server";
import { AccountsPageContent, readManagedAccounts } from "@/features/accounts/server";

export default async function AccountsPage() {
  let accounts;
  try {
    accounts = await readManagedAccounts();
  } catch (error) {
    const failure = classifyProtectedSessionFailure(error);
    if (failure.kind === "redirect-login") redirect("/login");
    if (failure.kind === "unavailable") return <RouteUnavailable requestId={failure.requestId} />;
    throw error;
  }
  const today = new Intl.DateTimeFormat("sv-SE", {
    timeZone: "Asia/Bangkok", year: "numeric", month: "2-digit", day: "2-digit",
  }).format(new Date());
  return <AccountsPageContent initialManagement={accounts} today={today} />;
}
