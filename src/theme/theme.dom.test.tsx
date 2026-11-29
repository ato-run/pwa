// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";

let dark = false;
const listeners = new Set<() => void>();
beforeEach(() => {
  vi.resetModules();
  localStorage.clear();
  dark = false;
  listeners.clear();
  vi.stubGlobal("matchMedia", vi.fn(() => ({
    get matches() { return dark; },
    addEventListener: (_: string, listener: () => void) => listeners.add(listener),
    removeEventListener: (_: string, listener: () => void) => listeners.delete(listener),
  })));
  document.documentElement.removeAttribute("data-theme");
  document.head.innerHTML = '<meta name="theme-color" content="#ffffff">';
});
afterEach(() => vi.unstubAllGlobals());

it("defaults to System and stores an explicit choice", async () => {
  const theme = await import("./theme");
  theme.applyTheme();
  expect(document.documentElement.dataset.theme).toBe("light");
  expect(localStorage.getItem(theme.THEME_STORAGE_KEY)).toBeNull();
  theme.setThemePreference("light");
  expect(localStorage.getItem(theme.THEME_STORAGE_KEY)).toBe("light");
  expect(document.documentElement.dataset.theme).toBe("light");
  expect(document.documentElement.style.colorScheme).toBe("light");
  theme.setThemePreference("dark");
  expect(document.documentElement.dataset.theme).toBe("dark");
  expect(document.documentElement.style.colorScheme).toBe("dark");
  expect(document.querySelector('meta[name="theme-color"]')?.getAttribute("content")).toBe("#080808");
  theme.setThemePreference("system");
  expect(localStorage.getItem(theme.THEME_STORAGE_KEY)).toBe("system");
  expect(document.documentElement.dataset.theme).toBe("light");
});

it("follows OS changes until an explicit light or dark preference is saved", async () => {
  const { act } = await import("react");
  const { createRoot } = await import("react-dom/client");
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  const theme = await import("./theme");
  function Probe() { theme.useThemePreference(); return null; }
  const host = document.createElement("div");
  const root = createRoot(host);
  await act(async () => root.render(<Probe />));
  expect(document.documentElement.dataset.theme).toBe("light");
  dark = true;
  await act(async () => listeners.forEach((listener) => listener()));
  expect(document.documentElement.dataset.theme).toBe("dark");
  expect(localStorage.getItem(theme.THEME_STORAGE_KEY)).toBeNull();
  // An explicit Light ignores the OS.
  await act(async () => theme.setThemePreference("light"));
  dark = true;
  await act(async () => listeners.forEach((listener) => listener()));
  expect(document.documentElement.dataset.theme).toBe("light");
  await act(async () => root.unmount());
});
