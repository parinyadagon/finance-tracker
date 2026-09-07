import type { Metadata } from "next";
import { connection } from "next/server";

import { SystemStatusPanel } from "@/components/system-status/system-status-panel";
import { readServerSystemHealth } from "@/lib/api/server";

export const metadata: Metadata = {
  title: "สถานะระบบ | Finance Tracker",
  description: "ตรวจสถานะการเชื่อมต่อของ Finance Tracker",
};

export default async function SystemStatusPage() {
  await connection();
  const health = await readServerSystemHealth();

  return (
    <main className="flex min-h-full flex-1 items-center justify-center bg-muted/30 p-4 sm:p-8">
      <SystemStatusPanel initialHealth={health} />
    </main>
  );
}
