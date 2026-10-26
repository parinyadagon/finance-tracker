"use client";

import type { AccountManagement } from "@/features/accounts/client";
import { readBrowserManagedAccounts } from "@/features/accounts/client";
import { useTransactionViews } from "@/features/transactions/client";
import { Button } from "@/components/ui/button";
import { Dashboard } from "./dashboard";

type DashboardContentProps = { management: AccountManagement; month: string };
export function DashboardContent({ management, month }: DashboardContentProps) {
  const { state, reload } = useTransactionViews({ initialViews: management, read: readBrowserManagedAccounts });
  if (state.kind === "ready") return <Dashboard accounts={state.value.accounts} month={month} />;
  return <section className="mx-auto flex max-w-4xl flex-col gap-4"><h1 className="text-page-title font-semibold">ภาพรวม</h1>
    <p role="status">{state.kind === "loading" ? "กำลังโหลดยอดปัจจุบัน…" : "โหลดยอดปัจจุบันไม่ได้"}</p>
    {state.kind === "failed" && <Button variant="outline" onClick={() => { void reload().catch(() => {}); }}>โหลดอีกครั้ง</Button>}
  </section>;
}
