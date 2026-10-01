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
      className="fixed inset-x-3 bottom-[calc(12px+env(safe-area-inset-bottom))] z-40 rounded-floating border border-floating-edge bg-sidebar p-1.5 shadow-surface md:static md:z-auto md:flex-1 md:rounded-none md:border-0 md:bg-transparent md:px-3 md:pb-4 md:shadow-none"
    >
      <ul className="grid grid-cols-6 gap-0.5 md:flex md:flex-col md:gap-1.5">
        {appNavigationItems.map((item) => {
          const { href, icon: Icon, label } = item;
          const current = activeHref === href;
          return (
            <li key={href}>
              <Link
                href={href}
                aria-current={current ? "page" : undefined}
                className={cn(
                  "focus-control press-feedback flex min-h-14 min-w-11 flex-col items-center justify-center gap-1 rounded-field px-0.5 py-2 text-center text-[11px] leading-snug font-medium text-muted-foreground transition-[background-color,color,scale] duration-150 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground active:scale-[0.96] md:min-h-11 md:flex-row md:justify-start md:gap-3 md:px-3 md:text-sm",
                  current &&
                    "bg-sidebar-accent font-semibold text-sidebar-accent-foreground shadow-primary",
                )}
              >
                <Icon className="size-5 shrink-0" aria-hidden="true" />
                <span>{label}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
