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

export function AppShell({
  actions,
  children,
  email,
  username,
}: {
  actions?: ReactNode;
  children: ReactNode;
  email: string;
  username: string;
}) {
  return (
    <AuthenticatedUserProvider session={{ username, email }}>
      <div className="min-h-dvh bg-background md:grid md:grid-cols-[240px_minmax(0,1fr)] md:items-start md:p-4">
        <aside className="contents md:sticky md:top-4 md:flex md:h-[calc(100dvh-32px)] md:min-h-0 md:flex-col md:overflow-y-auto md:rounded-floating md:border md:border-floating-edge md:bg-sidebar md:shadow-surface">
          <header className="flex flex-wrap items-center justify-between gap-3 px-[17px] py-4 md:flex-col md:items-stretch md:px-4 md:py-5">
            <div className="flex items-center gap-3">
              <span className="flex size-10 shrink-0 items-center justify-center rounded-field bg-sidebar-primary text-sidebar-primary-foreground">
                <WalletCardsIcon className="size-5" aria-hidden="true" />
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
          <div className="hidden shrink-0 items-center gap-3 px-4 py-4 md:flex">
            <Avatar>
              <AvatarFallback>{avatarFallback(username)}</AvatarFallback>
            </Avatar>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium">{username}</p>
              <p className="truncate text-xs text-muted-foreground">{email}</p>
            </div>
          </div>
        </aside>

        <main className="min-w-0 flex-1 px-[17px] pt-5 pb-[calc(96px+env(safe-area-inset-bottom))] md:px-7 md:pt-[27px] md:pb-7">
          {children}
        </main>
      </div>
    </AuthenticatedUserProvider>
  );
}
