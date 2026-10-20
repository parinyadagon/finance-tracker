"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import { cn } from "@/lib/utils";

import { appNavigationItems } from "./navigation-model";

function matchingNavigationHref(pathname: string) {
  return appNavigationItems
    .filter((item) => item.availability === "available")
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
      <ul className="grid grid-cols-6 gap-0.5 md:flex md:flex-col md:gap-1">
        {appNavigationItems.map((item) => {
          const { icon: Icon, label } = item;
          const itemClassName = "flex min-h-14 min-w-11 flex-col items-center justify-center gap-1 rounded-field px-0.5 py-2 text-center text-[11px] leading-snug font-medium text-muted-foreground md:min-h-control md:flex-row md:justify-start md:gap-2 md:px-2 md:text-sm";
          if (item.availability === "planned") {
            return (
              <li key={item.id}>
                <button
                  type="button"
                  disabled
                  aria-label={`${label} ยังไม่พร้อมใช้งาน`}
                  className={cn(itemClassName, "w-full cursor-not-allowed disabled:opacity-50")}
                >
                  <Icon className="size-4.5 shrink-0" aria-hidden="true" />
                  <span>{label}</span>
                </button>
              </li>
            );
          }
          const { href } = item;
          const current = activeHref === href;
          return (
            <li key={href}>
              <Link
                href={href}
                aria-current={current ? "page" : undefined}
                className={cn(
                  itemClassName,
                  "focus-control press-feedback hover:bg-sidebar-accent hover:text-sidebar-accent-foreground active:scale-[0.96]",
                  current &&
                    "bg-sidebar-accent font-semibold text-sidebar-accent-foreground shadow-primary",
                )}
              >
                <Icon className="size-4.5 shrink-0" aria-hidden="true" />
                <span>{label}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
