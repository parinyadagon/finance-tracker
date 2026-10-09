import { WalletCardsIcon } from "lucide-react";
import type { ReactNode } from "react";

import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Separator } from "@/components/ui/separator";
import { ThemeControl } from "@/components/theme/theme-control";
import { AuthenticatedUserProvider } from "@/providers/authenticated-user-provider";

import { AppNavigation } from "./app-navigation";

function avatarFallback(username: string) {
  return username.slice(0, 2).toLocaleUpperCase("th-TH") || "FT";
}

type AppShellProps = {
  actions?: ReactNode;
  children: ReactNode;
  email: string;
  username: string;
};

export function AppShell({
  actions,
  children,
  email,
  username,
}: AppShellProps) {
  return (
    <AuthenticatedUserProvider session={{ username, email }}>
      <div className="min-h-dvh bg-background md:grid md:grid-cols-[208px_minmax(0,1fr)] md:items-start md:p-4">
        <aside className="contents md:sticky md:top-4 md:flex md:h-[calc(100dvh-32px)] md:min-h-0 md:flex-col md:overflow-y-auto md:rounded-floating md:border md:border-floating-edge md:bg-sidebar md:shadow-surface">
          <header className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 md:flex-col md:items-stretch md:px-3">
            <div className="flex items-center gap-2">
              <span className="flex size-8 shrink-0 items-center justify-center rounded-field bg-sidebar-primary text-sidebar-primary-foreground">
                <WalletCardsIcon className="size-4" aria-hidden="true" />
              </span>
              <span className="font-semibold">Finance Tracker</span>
            </div>
            <div className="flex flex-wrap items-center justify-end gap-2">
              <ThemeControl />
              {actions}
            </div>
          </header>

          <AppNavigation />

          <Separator className="hidden md:block" />
          <div className="hidden shrink-0 items-center gap-2 px-3 py-3 md:flex">
            <Avatar>
              <AvatarFallback>{avatarFallback(username)}</AvatarFallback>
            </Avatar>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium">{username}</p>
              <p className="truncate text-xs text-muted-foreground">{email}</p>
            </div>
          </div>
        </aside>

        <main className="min-w-0 flex-1 px-4 pt-4 pb-[calc(96px+env(safe-area-inset-bottom))] md:px-5 md:pt-5 md:pb-5">
          {children}
        </main>
      </div>
    </AuthenticatedUserProvider>
  );
}
