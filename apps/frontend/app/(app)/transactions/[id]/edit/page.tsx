import { redirect } from "next/navigation";
import { isAPIError } from "@/lib/api/error";
import { presentAPIError } from "@/lib/api/error-presenter";
import { classifyProtectedSessionFailure } from "@/features/auth/server";
import { TransactionEditContent, readTransactionEditViews, transactionReturnTo, type TransactionEditInitial } from "@/features/transactions/server";

type TransactionEditPageProps = {
  params: Promise<TransactionEditRouteParams>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

type TransactionEditRouteParams = { id: string };

export default async function TransactionEditPage({ params, searchParams }: TransactionEditPageProps) {
  const [{ id }, query] = await Promise.all([params, searchParams]);
  const initial: TransactionEditInitial = {};
  try { initial.snapshot = await readTransactionEditViews(id); }
  catch (error) {
    if (classifyProtectedSessionFailure(error).kind === "redirect-login") redirect("/login");
    if (!isAPIError(error)) throw error;
    initial.failure = presentAPIError(error);
  }
  return <TransactionEditContent key={id} id={id} initial={initial} returnTo={transactionReturnTo(query.returnTo)} initialNow={new Date().toISOString()} />;
}
