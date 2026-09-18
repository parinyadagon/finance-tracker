import {
  BarChart3Icon,
  CirclePlusIcon,
  LayoutDashboardIcon,
  ListIcon,
  PiggyBankIcon,
  SettingsIcon,
} from "lucide-react";

export const appNavigationItems = [
  { href: "/", label: "หน้าแรก", icon: LayoutDashboardIcon },
  { href: "/transactions", label: "รายการ", icon: ListIcon },
  {
    href: "/transactions/new",
    label: "เพิ่มรายการ",
    icon: CirclePlusIcon,
    action: true,
  },
  { href: "/budget", label: "งบประมาณ", icon: PiggyBankIcon },
  { href: "/reports", label: "รายงาน", icon: BarChart3Icon },
  { href: "/settings", label: "ตั้งค่า", icon: SettingsIcon },
] as const;
