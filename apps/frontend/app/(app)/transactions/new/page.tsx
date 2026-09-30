import { redirect } from "next/navigation";
import { RouteUnavailable } from "@/components/errors/route-unavailable";
import { classifyProtectedSessionFailure } from "@/features/auth/server";
import { ExpensePageContent, IncomePageContent, readExpenseViews, readIncomeViews } from "@/features/transactions/server";

export default async function NewTransactionPage({ searchParams }: { searchParams: Promise<{ type?: string | string[] }> } = { searchParams: Promise.resolve({}) }) {
  const expense = (await searchParams).type === "expense";
  let views;
  try { views = await (expense ? readExpenseViews() : readIncomeViews()); }
  catch (error) {
    const failure = classifyProtectedSessionFailure(error);
    if (failure.kind === "redirect-login") redirect("/login");
    if (failure.kind === "unavailable") return <RouteUnavailable requestId={failure.requestId} />;
    throw error;
  }
  return expense
    ? <ExpensePageContent initialViews={views} initialNow={new Date().toISOString()} />
    : <IncomePageContent initialViews={views} initialNow={new Date().toISOString()} />;
}
