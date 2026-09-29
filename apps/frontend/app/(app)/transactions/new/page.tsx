import { redirect } from "next/navigation";
import { RouteUnavailable } from "@/components/errors/route-unavailable";
import { classifyProtectedSessionFailure } from "@/features/auth/server";
import { IncomePageContent, readIncomeViews } from "@/features/transactions/server";

export default async function NewIncomePage() {
  let views;
  try { views = await readIncomeViews(); }
  catch (error) {
    const failure = classifyProtectedSessionFailure(error);
    if (failure.kind === "redirect-login") redirect("/login");
    if (failure.kind === "unavailable") return <RouteUnavailable requestId={failure.requestId} />;
    throw error;
  }
  return <IncomePageContent initialViews={views} initialNow={new Date().toISOString()} />;
}
