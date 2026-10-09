"use client";

import { useRouter } from "next/navigation";

import { SafeErrorPanel } from "./safe-error-panel";

type RouteUnavailableProps = { requestId?: string };

export function RouteUnavailable({ requestId }: RouteUnavailableProps) {
  const router = useRouter();

  return (
    <main className="flex min-h-dvh items-center justify-center bg-muted/30 px-4 py-6">
      <SafeErrorPanel
        title="เปิดหน้านี้ไม่ได้"
        message="ระบบไม่พร้อมใช้งานชั่วคราว กรุณาลองใหม่อีกครั้ง"
        requestId={requestId}
        onRetry={() => router.refresh()}
      />
    </main>
  );
}
