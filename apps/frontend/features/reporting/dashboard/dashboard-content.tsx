"use client";

import type { AccountSummaryResponse } from "@/lib/api/generated/ledger";
import { readBrowserAccounts } from "@/features/accounts/client";
import { useTransactionViews } from "@/features/transactions/client";
import { Button } from "@/components/ui/button";
import { Dashboard } from "./dashboard";

type DashboardContentProps = { accounts: AccountSummaryResponse[]; month: string };
export function DashboardContent({ accounts, month }: DashboardContentProps) {
  const { state, reload } = useTransactionViews({ initialViews: accounts, read: readBrowserAccounts });
  if (state.kind === "ready") return <Dashboard accounts={state.value} month={month} />;
  return <section className="mx-auto flex max-w-4xl flex-col gap-4"><h1 className="text-page-title font-semibold">ภาพรวม</h1>
    <p role="status">{state.kind === "loading" ? "กำลังโหลดยอดปัจจุบัน…" : "โหลดยอดปัจจุบันไม่ได้"}</p>
    {state.kind === "failed" && <Button variant="outline" onClick={() => { void reload().catch(() => {}); }}>โหลดอีกครั้ง</Button>}
  </section>;
}
