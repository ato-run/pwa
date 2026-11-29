/**
 * ato.run's own chrome theme: System (the default), Light or Dark.
 *
 * Only the platform UI follows it. Apps keep their own colours: app frames
 * are rendered with `color-scheme: light` (see discovery.css), so an app
 * sees the same `prefers-color-scheme` and canvas it always has, and no
 * filter or injected style ever reaches it.
 *
 * The app and static pages apply the saved or system theme before the
 * first paint. This module follows the OS while the preference is System.
 */
export type ThemePreference = "light" | "dark" | "system";
export type ResolvedTheme = "light" | "dark";

export const THEME_STORAGE_KEY = "ato.theme.v1";
const DARK_QUERY = "(prefers-color-scheme: dark)";
const listeners = new Set<() => void>();

function readPreference(): ThemePreference {
  try {
    const value = localStorage.getItem(THEME_STORAGE_KEY);
    return value === "light" || value === "dark" ? value : "system";
  } catch {
    return "system";
  }
}

let preference: ThemePreference = typeof window === "undefined" ? "system" : readPreference();

function systemTheme(): ResolvedTheme {
  return typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia(DARK_QUERY).matches
    ? "dark"
    : "light";
}

export function resolveTheme(value: ThemePreference = preference): ResolvedTheme {
  return value === "system" ? systemTheme() : value;
}

/** Sets `data-theme` and the root colour scheme; nothing else changes. */
export function applyTheme(value: ThemePreference = preference) {
  if (typeof document === "undefined") return;
  const resolved = resolveTheme(value);
  const root = document.documentElement;
  if (root.dataset.theme !== resolved) root.dataset.theme = resolved;
  root.style.colorScheme = resolved;
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", resolved === "dark" ? "#080808" : "#ffffff");
}

export function setThemePreference(value: ThemePreference) {
  preference = value;
  try {
    localStorage.setItem(THEME_STORAGE_KEY, value);
  } catch {
    // Device-local preference; the theme still changes for this visit.
  }
  applyTheme(value);
  listeners.forEach((listener) => listener());
}

export function subscribeToThemePreference(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function getThemePreference(): ThemePreference {
  return preference;
}

export function watchSystemTheme(onChange: () => void): () => void {
  if (typeof window.matchMedia !== "function") return () => {};
  const query = window.matchMedia(DARK_QUERY);
  const follow = () => {
    if (preference === "system") onChange();
  };
  query.addEventListener("change", follow);
  return () => query.removeEventListener("change", follow);
}
