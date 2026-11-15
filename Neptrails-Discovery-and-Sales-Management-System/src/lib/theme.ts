export type ThemePreference = "light" | "dark" | "system";
export const THEME_STORAGE_KEY = "neptrails-discovery-theme";
const THEME_EVENT = "neptrails-theme-change";

function isPreference(value: unknown): value is ThemePreference {
  return value === "light" || value === "dark" || value === "system";
}

// Fixed application code only: no request values or user text enter this script.
// Run in <head> before paint so a saved dark preference never flashes white.
export const THEME_INIT_SCRIPT = `(() => {
  let preference = "system";
  try {
    const saved = localStorage.getItem("${THEME_STORAGE_KEY}");
    if (saved === "light" || saved === "dark" || saved === "system") preference = saved;
  } catch {}
  const dark = preference === "dark" || (preference === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.dataset.theme = dark ? "dark" : "light";
  document.documentElement.dataset.themePreference = preference;
})();`;

export function getThemePreference(): ThemePreference {
  const preference = document.documentElement.dataset.themePreference;
  return isPreference(preference) ? preference : "system";
}

function readSavedPreference(): ThemePreference {
  try {
    const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
    return isPreference(saved) ? saved : "system";
  } catch { return getThemePreference(); }
}

function applyPreference(preference: ThemePreference) {
  document.documentElement.dataset.themePreference = preference;
  document.documentElement.dataset.theme = preference === "dark" ||
    (preference === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches) ? "dark" : "light";
}

export function setThemePreference(preference: ThemePreference) {
  if (!isPreference(preference)) return;
  applyPreference(preference);
  try { window.localStorage.setItem(THEME_STORAGE_KEY, preference); } catch { /* The switch still works when storage is unavailable. */ }
  window.dispatchEvent(new Event(THEME_EVENT));
}

export function subscribeToTheme(onChange: () => void) {
  const media = window.matchMedia("(prefers-color-scheme: dark)");
  const refreshSystem = () => {
    if (getThemePreference() === "system") applyPreference("system");
    onChange();
  };
  const syncStorage = (event: StorageEvent) => {
    if (event.key !== THEME_STORAGE_KEY && event.key !== null) return;
    applyPreference(readSavedPreference());
    onChange();
  };
  applyPreference(readSavedPreference());
  media.addEventListener("change", refreshSystem);
  window.addEventListener("storage", syncStorage);
  window.addEventListener(THEME_EVENT, onChange);
  return () => {
    media.removeEventListener("change", refreshSystem);
    window.removeEventListener("storage", syncStorage);
    window.removeEventListener(THEME_EVENT, onChange);
  };
}
