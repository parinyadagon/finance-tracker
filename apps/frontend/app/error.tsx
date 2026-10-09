"use client";

import { SafeErrorPanel } from "@/components/errors/safe-error-panel";
import { presentAPIError } from "@/lib/api/error-presenter";

type ErrorBoundaryProps = {
  error: Error & ErrorDigest;
  retry: () => void;
};

type ErrorDigest = { digest?: string };

export default function ErrorBoundary({
  error,
  retry,
}: ErrorBoundaryProps) {
  const presented = presentAPIError(error);

  return (
    <main className="flex min-h-dvh items-center justify-center bg-muted/30 px-4 py-6">
      <SafeErrorPanel
        title="เกิดข้อผิดพลาด"
        message={presented.message}
        requestId={presented.requestId}
        onRetry={retry}
      />
    </main>
  );
}
