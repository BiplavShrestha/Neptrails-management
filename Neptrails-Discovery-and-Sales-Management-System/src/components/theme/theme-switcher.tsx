"use client";

import { Monitor, Moon, Sun } from "lucide-react";
import { useSyncExternalStore } from "react";
import { getThemePreference, setThemePreference, subscribeToTheme, type ThemePreference } from "@/lib/theme";

export function ThemeSwitcher() {
  const preference = useSyncExternalStore(subscribeToTheme, getThemePreference, () => "system" as const);
  const Icon = preference === "system" ? Monitor : preference === "dark" ? Moon : Sun;
  return <label className="app-theme-switcher inline-flex shrink-0 items-center gap-2 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-2.5 py-2 text-sm text-slate-700 dark:text-slate-300">
    <Icon aria-hidden="true" className="h-4 w-4" />
    <span className="sr-only">Color theme</span>
    <select aria-label="Color theme" className="max-w-16 cursor-pointer rounded bg-transparent text-sm font-medium outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 sm:max-w-24" onChange={(event) => setThemePreference(event.target.value as ThemePreference)} value={preference}>
      <option value="light">Light</option><option value="dark">Dark</option><option value="system">System</option>
    </select>
  </label>;
}
