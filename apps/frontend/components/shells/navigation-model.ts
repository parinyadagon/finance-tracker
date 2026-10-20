import {
  BarChart3Icon,
  CirclePlusIcon,
  LayoutDashboardIcon,
  ListIcon,
  PiggyBankIcon,
  SettingsIcon,
} from "lucide-react";

export const appNavigationItems = [
  { availability: "available", href: "/", label: "หน้าแรก", icon: LayoutDashboardIcon },
  { availability: "available", href: "/transactions", label: "รายการ", icon: ListIcon },
  {
    availability: "available",
    href: "/transactions/new",
    label: "เพิ่มรายการ",
    icon: CirclePlusIcon,
    action: true,
  },
  { availability: "planned", id: "budget", label: "งบประมาณ", icon: PiggyBankIcon },
  { availability: "planned", id: "reports", label: "รายงาน", icon: BarChart3Icon },
  { availability: "available", href: "/settings", label: "ตั้งค่า", icon: SettingsIcon },
] as const;
