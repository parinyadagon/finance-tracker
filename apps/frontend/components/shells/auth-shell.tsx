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
    <main className="flex min-h-dvh flex-col bg-background">
      <header className="flex flex-wrap items-center justify-between gap-4 px-[17px] py-5 md:px-7">
        <div className="flex min-w-0 items-center gap-3">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-field bg-primary text-primary-foreground">
            <WalletCardsIcon className="size-5" aria-hidden="true" />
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
      <div className="flex flex-1 items-center justify-center px-[17px] py-10 md:px-7">
        <div className="w-full min-w-0 max-w-md">{children}</div>
      </div>
    </main>
  );
}
