// The installed extension set. One per document, fixed by the entry before the
// first render; components read it with `useExtensions()`. A distribution may
// install it a second time when something it carries (the host's branding)
// arrives after the first paint: the screens subscribe, so the brand reaches
// every route instead of only the ones rendered after it resolved.
import { useSyncExternalStore } from "react";
import { atoBranding, type Branding } from "@/app/branding";
import type { AppExtensionSet, AppExtensions } from "./types";

const EMPTY: AppExtensions = {
  branding: atoBranding,
  boot: [],
  routes: [],
  standaloneRoutes: [],
  overlays: [],
  url: {},
  onAccountChange: [],
  shell: {},
  header: { navItems: [], actions: [], accountMenuItems: [] },
  library: { addRoute: "/apps/import", orderLabel: true },
  details: {},
  settings: { sections: [] },
  labels: { notFoundAction: "Library", siteName: "Ato" },
};

/**
 * Merge sets left to right. Lists concatenate with LATER sets first, so a
 * distribution's routes are asked before the core's; single slots and group
 * fields take the last value given.
 */
export function composeExtensions(...sets: ReadonlyArray<AppExtensionSet>): AppExtensions {
  let merged: AppExtensions = EMPTY;
  for (const set of sets) {
    const next = { ...merged } as Record<string, unknown>;
    for (const [key, value] of Object.entries(set)) {
      if (value === undefined) continue;
      const current = (merged as Record<string, unknown>)[key];
      if (Array.isArray(value)) next[key] = [...value, ...(current as unknown[])];
      else if (typeof value === "object" && value !== null && typeof current === "object" && current !== null) {
        const group = { ...(current as Record<string, unknown>) };
        for (const [field, fieldValue] of Object.entries(value)) {
          if (fieldValue === undefined) continue;
          const currentField = group[field];
          group[field] = Array.isArray(fieldValue) && Array.isArray(currentField)
            ? [...currentField, ...fieldValue]
            : fieldValue;
        }
        next[key] = group;
      } else next[key] = value;
    }
    merged = next as AppExtensions;
  }
  return merged;
}

let installed: AppExtensions = EMPTY;
const listeners = new Set<() => void>();

/**
 * Install the document's extension set. Called by the entry before the first
 * render, and again when a distribution learns something the set carries (the
 * host's branding) after the first paint — every subscribed screen re-reads it.
 */
export function installExtensions(...sets: ReadonlyArray<AppExtensionSet>): AppExtensions {
  installed = composeExtensions(...sets);
  for (const listener of [...listeners]) listener();
  return installed;
}

/** The installed set outside React. */
export function extensions(): AppExtensions {
  return installed;
}

function subscribeToExtensions(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** The installed set as the live value the screens read. */
export function useExtensions(): AppExtensions {
  return useSyncExternalStore(subscribeToExtensions, extensions, extensions);
}

/** The operating organization's branding; the Ato default unless a
 *  distribution installed its own. */
export function useBranding(): Branding {
  return useExtensions().branding;
}
