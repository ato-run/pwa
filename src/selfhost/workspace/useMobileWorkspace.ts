/**
 * Whether this document is the mobile workspace: 760px and below, the same
 * boundary the stylesheet uses to hide the rail.
 *
 * The layout is decided in JS because the Dock is not a restyled rail — it is a
 * different control with its own sheet — so only one of the two is in the DOM.
 * matchMedia is absent in jsdom and in an older embedding: the window width is
 * then the fallback, and there is no change listener to subscribe to.
 */
import { useSyncExternalStore } from "react";

export const MOBILE_WORKSPACE_QUERY = "(max-width: 760px)";

function mobileNow(): boolean {
  if (typeof window === "undefined") return false;
  if (typeof window.matchMedia === "function") {
    return window.matchMedia(MOBILE_WORKSPACE_QUERY).matches;
  }
  return window.innerWidth <= 760;
}

function subscribeMobile(onChange: () => void): () => void {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return () => {};
  }
  const media = window.matchMedia(MOBILE_WORKSPACE_QUERY);
  const listener = () => onChange();
  if (typeof media.addEventListener === "function") {
    media.addEventListener("change", listener);
    return () => media.removeEventListener("change", listener);
  }
  const legacy = media as MediaQueryList & {
    addListener?: (callback: () => void) => void;
    removeListener?: (callback: () => void) => void;
  };
  legacy.addListener?.(listener);
  return () => legacy.removeListener?.(listener);
}

/** The mobile workspace for this render, and on every crossing of the boundary. */
export function useMobileWorkspace(): boolean {
  return useSyncExternalStore(subscribeMobile, mobileNow, () => false);
}
