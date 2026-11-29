import { useEffect, useSyncExternalStore } from "react";
import { applyTheme, getThemePreference, setThemePreference, subscribeToThemePreference, watchSystemTheme, type ThemePreference } from "./themePreference";

export { applyTheme, resolveTheme, setThemePreference, THEME_STORAGE_KEY } from "./themePreference";
export type { ResolvedTheme, ThemePreference } from "./themePreference";

/** The chosen preference; keeps System in step with the OS. */
export function useThemePreference(): [ThemePreference, (value: ThemePreference) => void] {
  const value = useSyncExternalStore(subscribeToThemePreference, getThemePreference, (): ThemePreference => "system");
  useEffect(() => {
    applyTheme(value);
    if (value === "system") return watchSystemTheme(() => applyTheme("system"));
  }, [value]);
  return [value, setThemePreference];
}
