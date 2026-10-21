import type { ReactNode } from "react";
import { ArrowDownLeftIcon, ArrowUpRightIcon, ArrowRightLeftIcon } from "lucide-react";

import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

type TransactionTypeNavigationProps = {
  type: "income" | "expense" | "transfer";
  onTypeChange: (type: "income" | "expense" | "transfer") => void;
  children: ReactNode;
};

export function TransactionTypeNavigation({ type, onTypeChange, children }: TransactionTypeNavigationProps) {
  const items = [
    { type: "income", label: "รายรับ", icon: ArrowDownLeftIcon },
    { type: "expense", label: "รายจ่าย", icon: ArrowUpRightIcon },
    { type: "transfer", label: "โอนเงิน", icon: ArrowRightLeftIcon },
  ] as const;

  return (
    <Tabs value={type} onValueChange={(value) => {
      if (value === "income" || value === "expense" || value === "transfer") onTypeChange(value);
    }}>
      <TabsList aria-label="ประเภทรายการ" activateOnFocus={false}>
        {items.map(({ type: value, label, icon: Icon }) => (
          <TabsTrigger key={value} value={value}>
            <Icon aria-hidden="true" />{label}
          </TabsTrigger>
        ))}
      </TabsList>
      {items.map(({ type: value }) => (
        <TabsContent key={value} value={value}>{type === value ? children : null}</TabsContent>
      ))}
    </Tabs>
  );
}
