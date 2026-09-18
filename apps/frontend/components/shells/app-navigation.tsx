"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import { cn } from "@/lib/utils";

import { appNavigationItems } from "./navigation-model";

function matchingNavigationHref(pathname: string) {
  return appNavigationItems
    .filter(({ href }) =>
      href === "/"
        ? pathname === "/"
        : pathname === href || pathname.startsWith(`${href}/`),
    )
    .sort((left, right) => right.href.length - left.href.length)[0]?.href;
}

export function AppNavigation() {
  const pathname = usePathname();
  const activeHref = matchingNavigationHref(pathname);

  return (
    <nav
      aria-label="เมนูหลัก"
      className="fixed inset-x-0 bottom-0 border-t bg-sidebar/95 px-1 pb-[env(safe-area-inset-bottom)] backdrop-blur md:static md:flex-1 md:border-t-0 md:bg-transparent md:px-3 md:pb-0 md:backdrop-blur-none"
    >
      <ul className="grid grid-cols-6 md:flex md:flex-col md:gap-1">
        {appNavigationItems.map((item) => {
          const { href, icon: Icon, label } = item;
          const action = "action" in item && item.action;
          const current = activeHref === href;
          return (
            <li key={href}>
              <Link
                href={href}
                aria-current={current ? "page" : undefined}
                className={cn(
                  "flex min-h-14 flex-col items-center justify-center gap-1 rounded-lg px-1 py-2 text-[0.65rem] font-medium text-muted-foreground transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-sidebar-ring/50 md:min-h-10 md:flex-row md:justify-start md:gap-3 md:px-3 md:text-sm",
                  current &&
                    "bg-sidebar-accent text-sidebar-accent-foreground",
                  action &&
                    "mx-auto -mt-3 size-14 rounded-full bg-sidebar-primary text-sidebar-primary-foreground shadow-sm hover:bg-sidebar-primary/85 hover:text-sidebar-primary-foreground md:mx-0 md:mt-0 md:size-auto md:rounded-lg",
                )}
              >
                <Icon className="size-5 shrink-0" aria-hidden="true" />
                <span className={cn(action && "md:inline")}>{label}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
