import { WalletCardsIcon } from "lucide-react";
import type { ReactNode } from "react";

import { ThemeControl } from "@/components/theme/theme-control";

export function AuthShell({
  actions,
  children,
}: {
  actions?: ReactNode;
  children: ReactNode;
}) {
  return (
    <main className="flex min-h-dvh flex-col bg-muted/30">
      <header className="flex items-center justify-between gap-4 px-4 py-4 sm:px-6">
        <div className="flex items-center gap-3">
          <span className="flex size-9 items-center justify-center rounded-xl bg-primary text-primary-foreground">
            <WalletCardsIcon className="size-5" aria-hidden="true" />
          </span>
          <div className="flex flex-col">
            <span className="font-semibold">Finance Tracker</span>
            <span className="text-xs text-muted-foreground">
              จัดการเงินของคุณให้ชัดเจนขึ้น
            </span>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <ThemeControl />
          {actions}
        </div>
      </header>
      <div className="flex flex-1 items-center justify-center px-4 py-10">
        <div className="w-full max-w-md">{children}</div>
      </div>
    </main>
  );
}
