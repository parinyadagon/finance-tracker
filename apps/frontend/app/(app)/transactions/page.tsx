import Link from "next/link";
import { redirect } from "next/navigation";
import { PlusIcon } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { RouteUnavailable } from "@/components/errors/route-unavailable";
import { classifyProtectedSessionFailure } from "@/features/auth/server";
import { RecentTransactions, readRecentTransactions } from "@/features/transactions/server";

export default async function TransactionsPage() {
  let transactions;
  try { transactions = await readRecentTransactions(); }
  catch (error) {
    const failure = classifyProtectedSessionFailure(error);
    if (failure.kind === "redirect-login") redirect("/login");
    if (failure.kind === "unavailable") return <RouteUnavailable requestId={failure.requestId} />;
    throw error;
  }
  return <div className="mx-auto flex w-full max-w-2xl flex-col gap-4">
    <header className="flex flex-wrap items-center justify-between gap-3"><h1 className="text-page-title font-semibold">รายการธุรกรรม</h1>
      <Link href="/transactions/new" className={buttonVariants()}><PlusIcon data-icon="inline-start" aria-hidden="true" />เพิ่มรายการ</Link>
    </header>
    <RecentTransactions transactions={transactions} />
  </div>;
}
