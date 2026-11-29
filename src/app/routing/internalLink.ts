/**
 * Internal links — an anchor that stays an anchor, but navigates in-app.
 *
 * This app routes on `history.pushState` (see `useAppNavigation`) and has no
 * global anchor click interception, so a plain `<a href="/somewhere">` to an
 * in-app route causes a FULL PAGE RELOAD: the bundle is refetched and the
 * whole app re-initializes, with a white flash where an in-app transition
 * would have been instant.
 *
 * The fix is deliberately not `<button onClick={navigate}>`: keeping a real
 * `href` is what makes ⌘/Ctrl-click, middle-click, "open in new tab" and
 * "copy link address" keep working, and what lets the link be read by
 * assistive tech as the link it is. Only an unmodified primary click is
 * taken over. Same reasoning as `openApp.ts` — that one is the rule for
 * links leaving for an App's OWN origin; this one is the rule for links
 * staying inside this app.
 */
import type { MouseEvent } from "react";

/**
 * True when a click should be left to the browser: a non-primary button, or
 * any modifier the user pressed precisely because they want the browser's
 * own behavior (new tab, new window, download).
 */
function isBrowserOwnedClick(event: MouseEvent<HTMLAnchorElement>): boolean {
  return (
    event.button !== 0 ||
    event.metaKey ||
    event.ctrlKey ||
    event.shiftKey ||
    event.altKey
  );
}

export function internalLinkProps(
  href: string,
  navigate: (route: string) => void,
): {
  href: string;
  onClick: (event: MouseEvent<HTMLAnchorElement>) => void;
} {
  return {
    href,
    onClick: (event: MouseEvent<HTMLAnchorElement>) => {
      if (isBrowserOwnedClick(event)) return;
      event.preventDefault();
      navigate(href);
    },
  };
}
