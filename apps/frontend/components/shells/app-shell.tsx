import { WalletCardsIcon } from "lucide-react";
import type { ReactNode } from "react";

import { Avatar, AvatarFallback } from "@/components/ui/avatar";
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
      <div className="min-h-dvh bg-background md:grid md:grid-cols-[17rem_minmax(0,1fr)]">
        <aside className="contents md:sticky md:top-0 md:flex md:h-dvh md:flex-col md:border-r md:bg-sidebar">
          <header className="fixed inset-x-0 top-0 flex h-16 items-center justify-between gap-3 border-b bg-background/95 px-4 backdrop-blur md:static md:h-auto md:flex-col md:items-stretch md:border-b-0 md:bg-transparent md:px-4 md:py-5 md:backdrop-blur-none">
            <div className="flex items-center gap-3">
              <span className="flex size-9 items-center justify-center rounded-xl bg-sidebar-primary text-sidebar-primary-foreground">
                <WalletCardsIcon className="size-5" aria-hidden="true" />
              </span>
              <span className="font-semibold">Finance Tracker</span>
            </div>
            <div className="flex items-center justify-end gap-2">
              <ThemeControl />
              {actions}
            </div>
          </header>

          <AppNavigation />

          <div className="hidden items-center gap-3 border-t px-4 py-4 md:flex">
            <Avatar>
              <AvatarFallback>{avatarFallback(username)}</AvatarFallback>
            </Avatar>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium">{username}</p>
              <p className="truncate text-xs text-muted-foreground">{email}</p>
            </div>
          </div>
        </aside>

        <main className="min-w-0 flex-1 px-4 pb-24 pt-20 sm:px-6 md:px-8 md:pb-8 md:pt-8">
          {children}
        </main>
      </div>
    </AuthenticatedUserProvider>
  );
}
