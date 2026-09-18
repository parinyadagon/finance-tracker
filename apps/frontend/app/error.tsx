"use client";

import { SafeErrorPanel } from "@/components/errors/safe-error-panel";
import { presentAPIError } from "@/lib/api/error-presenter";

export default function ErrorBoundary({
  error,
  retry,
}: {
  error: Error & { digest?: string };
  retry: () => void;
}) {
  const presented = presentAPIError(error);

  return (
    <main className="flex min-h-dvh items-center justify-center bg-muted/30 px-4 py-10">
      <SafeErrorPanel
        title="เกิดข้อผิดพลาด"
        message={presented.message}
        requestId={presented.requestId}
        onRetry={retry}
      />
    </main>
  );
}
