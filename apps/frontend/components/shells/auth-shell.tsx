import { WalletCardsIcon } from "lucide-react";
import type { ReactNode } from "react";

import { ThemeControl } from "@/components/theme/theme-control";

type AuthShellProps = {
  actions?: ReactNode;
  children: ReactNode;
};

export function AuthShell({
  actions,
  children,
}: AuthShellProps) {
  return (
    <main className="flex min-h-dvh flex-col bg-background">
      <header className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 md:px-5">
        <div className="flex min-w-0 items-center gap-2">
          <span className="flex size-8 shrink-0 items-center justify-center rounded-field bg-primary text-primary-foreground">
            <WalletCardsIcon className="size-4" aria-hidden="true" />
          </span>
          <div className="flex flex-col">
            <span className="font-semibold">Finance Tracker</span>
            <span className="text-xs text-muted-foreground">
              จัดการเงินของคุณให้ชัดเจนขึ้น
            </span>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <ThemeControl />
          {actions}
        </div>
      </header>
      <div className="flex flex-1 items-center justify-center px-4 py-6 md:px-5">
        <div className="w-full min-w-0 max-w-sm">{children}</div>
      </div>
    </main>
  );
}
