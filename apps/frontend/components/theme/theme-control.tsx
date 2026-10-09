"use client";

import { MonitorIcon, MoonIcon, SunIcon } from "lucide-react";

import {
  ToggleGroup,
  ToggleGroupItem,
} from "@/components/ui/toggle-group";
import {
  themePreferences,
  type ThemePreference,
} from "@/lib/theme";
import { useTheme } from "@/providers/theme-provider";

type ThemeOption = { label: string; icon: typeof SunIcon };

const themeOptions = {
  light: { label: "ใช้ธีมสว่าง", icon: SunIcon },
  dark: { label: "ใช้ธีมมืด", icon: MoonIcon },
  system: { label: "ใช้ธีมตามระบบ", icon: MonitorIcon },
} satisfies Record<
  ThemePreference,
  ThemeOption
>;

export function ThemeControl() {
  const { theme, setTheme } = useTheme();

  return (
    <ToggleGroup
      aria-label="เลือกธีม"
      value={[theme]}
      onValueChange={(values) => {
        const selected = values.at(-1);
        if (selected && themePreferences.includes(selected as ThemePreference)) {
          setTheme(selected as ThemePreference);
        }
      }}
      variant="outline"
      size="sm"
      spacing={0}
    >
      {themePreferences.map((preference) => {
        const option = themeOptions[preference];
        const Icon = option.icon;
        return (
          <ToggleGroupItem
            key={preference}
            value={preference}
            aria-label={option.label}
            title={option.label}
          >
            <Icon data-icon="inline-start" />
          </ToggleGroupItem>
        );
      })}
    </ToggleGroup>
  );
}
