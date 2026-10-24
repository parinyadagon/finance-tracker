import { redirect } from "next/navigation";
import { RouteUnavailable } from "@/components/errors/route-unavailable";
import { classifyProtectedSessionFailure } from "@/features/auth/server";
import { readAccounts } from "@/features/accounts/server";
import { ReconciliationContent, reconciliationSelection } from "@/features/transactions/server";

type SearchParams = Record<string, string | string[] | undefined>;
type ReconciliationPageProps = { searchParams: Promise<SearchParams> };
export default async function ReconciliationPage({ searchParams }: ReconciliationPageProps) {
  const params = await searchParams;
  let accounts;
  try { accounts = await readAccounts(); }
  catch (error) {
    const failure = classifyProtectedSessionFailure(error);
    if (failure.kind === "redirect-login") redirect("/login");
    if (failure.kind === "unavailable") return <RouteUnavailable requestId={failure.requestId} />;
    throw error;
  }
  return <ReconciliationContent initialAccounts={accounts} initialNow={new Date().toISOString()} {...reconciliationSelection(params.accountId, accounts)} />;
}
