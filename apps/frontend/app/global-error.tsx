"use client";

import { SafeErrorPanel } from "@/components/errors/safe-error-panel";

import "./globals.css";

type GlobalErrorProps = { retry: () => void };

export default function GlobalError({ retry }: GlobalErrorProps) {
  return (
    <html lang="th" data-theme="system">
      <body>
        <title>เกิดข้อผิดพลาด | Finance Tracker</title>
        <main className="flex min-h-dvh items-center justify-center bg-muted/30 px-4 py-6">
          <SafeErrorPanel
            title="เกิดข้อผิดพลาด"
            message="ไม่สามารถดำเนินการได้ กรุณาลองใหม่อีกครั้ง"
            onRetry={retry}
          />
        </main>
      </body>
    </html>
  );
}
