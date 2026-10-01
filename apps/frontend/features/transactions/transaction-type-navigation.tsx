import Link from "next/link";
import { ArrowDownLeftIcon, ArrowUpRightIcon } from "lucide-react";

import { cn } from "@/lib/utils";

export function TransactionTypeNavigation({ type }: { type: "income" | "expense" }) {
  const items = [
    { type: "income", href: "/transactions/new", label: "รายรับ", icon: ArrowDownLeftIcon },
    { type: "expense", href: "/transactions/new?type=expense", label: "รายจ่าย", icon: ArrowUpRightIcon },
  ] as const;

  return (
    <nav aria-label="ประเภทรายการ" className="flex w-full gap-1 rounded-full border border-border bg-muted p-1 sm:w-fit">
      {items.map(({ type: value, href, label, icon: Icon }) => (
        <Link
          key={value}
          href={href}
          aria-current={type === value ? "page" : undefined}
          className={cn(
            "focus-control press-feedback flex min-h-11 min-w-28 flex-1 items-center justify-center gap-2 rounded-full border border-transparent px-4 font-medium transition-[background-color,color,scale,box-shadow] duration-150 active:scale-[0.98]",
            type === value
              ? "border-action-foreground/35 bg-primary font-semibold text-primary-foreground shadow-primary"
              : "text-muted-foreground hover:bg-card hover:text-foreground",
          )}
        >
          <Icon className="size-4" aria-hidden="true" />
          {label}
        </Link>
      ))}
    </nav>
  );
}
