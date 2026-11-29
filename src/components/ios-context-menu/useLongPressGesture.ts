/**
 * Long-press opens the App menu — touch only, Pointer Events only.
 *
 * The menu opens WHEN THE FINGER LIFTS, not when the threshold is reached.
 * Crossing the threshold only records that this press has become a hold; the
 * release is what opens the menu, once. Holding longer changes nothing, and a
 * hold that turns into a swipe still opens nothing.
 *
 * ## Why suppressing `contextmenu` is not enough
 *
 * An earlier version cancelled `contextmenu` and set `-webkit-touch-callout:
 * none` on the icon, and iOS still took the gesture. WebKit builds a link's
 * callout from the LINK ELEMENT's own computed style — the property is
 * inherited, but the anchor is the ancestor here, so a declaration on a
 * descendant never reaches the element WebKit consults. That suppression lives
 * in `globals.css` on `.app-tile-main` itself and must stay there; this hook
 * owns only the gesture.
 *
 * ## The trailing mouse events
 *
 * A touch that ends produces `pointerup`, then a compatibility
 * `mousedown` / `mouseup` / `click` at the release point ~7ms later (measured
 * on the deployed build). Because the menu now appears at `pointerup`, those
 * three arrive with the menu already on screen and would otherwise open the
 * App, pick whatever item sits under the finger, or dismiss the menu through
 * the outside-click handler.
 *
 * They are swallowed at the document in the capture phase, for this gesture
 * only: the listeners are installed when the menu opens and removed on the
 * first of "all three seen", a short timeout, or the next real press. That is
 * a suppression of the INPUT rather than a menu that is mounted inert and then
 * armed — the menu is simply not there until the release, so nothing can leak
 * through it to the link underneath.
 *
 * Desktop is deliberately excluded: a mouse `pointerdown` never starts the
 * timer, so right-click, text selection and the `⋯` button behave exactly as
 * before. Keyboard never produces pointer events, so Tab / Enter / Escape are
 * untouched.
 *
 * ## Scrolling is not holding
 *
 * Movement on the ELEMENT is not a reliable way to hear about a scroll. Once
 * WebKit decides a touch is a pan it stops delivering `pointermove` to the
 * target and sends `pointercancel` — but only once it has decided, which is
 * after the finger has already been down for a while. A slow pan that stays
 * inside the tolerance for 300ms therefore crossed the threshold, lifted the
 * icon, and dropped it again a frame later when the pan began: a flash under
 * the finger at the exact moment the strip starts moving.
 *
 * So a press also listens for a real SCROLL, and any scroll ends it. The
 * listener is at the document in the capture phase, because `scroll` does not
 * bubble and the strip's own scroller is a descendant of the tile's ancestors,
 * not of the document's children. It exists only while a touch is down — armed
 * at `pointerdown`, removed by the one exit every press goes through — so there
 * is never a document listener per tile sitting idle.
 */

import { useCallback, useEffect, useRef, useState } from "react";

/**
 * How long the pointer stays down before the press counts as a hold.
 *
 * Shorter than the platform's ~500ms: on this launcher the hold is the primary
 * way into a tile's menu, and 500ms made it feel like it had not registered.
 */
export const LONG_PRESS_DELAY_MS = 300;

/** How far the pointer may wander before the hold is a scroll/drag instead. */
export const LONG_PRESS_MOVE_TOLERANCE_PX = 10;

/**
 * How long to keep watching for the trailing compatibility mouse events.
 *
 * They land ~7ms after `pointerup`. This is the ceiling on how long the
 * suppression may sit armed if the browser never sends them, so a genuine tap
 * that comes afterwards is never refused. Any new press clears it earlier.
 */
export const TRAILING_CLICK_WINDOW_MS = 700;

export interface LongPressGesture {
  onPointerDown: (event: React.PointerEvent) => void;
  onPointerMove: (event: React.PointerEvent) => void;
  onPointerUp: (event: React.PointerEvent) => void;
  onPointerCancel: () => void;
  /**
   * Attach with `onContextMenu`. Suppresses the browser menu whenever a touch
   * gesture is behind it or the App menu is open. It never OPENS the menu —
   * the release is the only path in. A desktop right-click with no touch
   * behind it still gets its native menu, so "copy link address" keeps
   * working.
   */
  onContextMenu: (event: React.MouseEvent) => void;
  /**
   * True once this press has crossed the threshold and is still a hold. The
   * tile uses it for a flat, non-moving acknowledgement — no scale, no
   * offset, nothing that would shift what is under the finger.
   */
  holding: boolean;
}

export function useLongPressGesture(
  onOpenMenu: () => void,
  options: { delayMs?: number; menuOpen?: boolean } = {},
): LongPressGesture {
  const { delayMs = LONG_PRESS_DELAY_MS, menuOpen = false } = options;
  const timer = useRef<number | null>(null);
  const start = useRef<{ x: number; y: number } | null>(null);
  /** The pointer that started the press. A second one means pinch, not hold. */
  const pressPointerId = useRef<number | null>(null);
  const touchActive = useRef(false);
  /** Crossed the threshold and not since cancelled: the release will open. */
  const held = useRef(false);
  const [holding, setHolding] = useState(false);
  /** Removes the trailing-mouse-event suppression, if it is installed. */
  const releaseSuppression = useRef<(() => void) | null>(null);
  /** Removes the scroll cancellation, if it is armed. */
  const releaseScrollWatch = useRef<(() => void) | null>(null);

  const clearTimer = useCallback(() => {
    if (timer.current !== null) {
      window.clearTimeout(timer.current);
      timer.current = null;
    }
  }, []);

  const disarmScrollCancel = useCallback(() => {
    releaseScrollWatch.current?.();
    releaseScrollWatch.current = null;
  }, []);

  /** One exit for every way a press stops being a press. */
  const endPress = useCallback(() => {
    disarmScrollCancel();
    clearTimer();
    start.current = null;
    pressPointerId.current = null;
    touchActive.current = false;
    held.current = false;
    setHolding(false);
  }, [clearTimer, disarmScrollCancel]);

  /**
   * Watch for a scroll for as long as this press lasts.
   *
   * Capture phase at the document: `scroll` does not bubble, so a listener on
   * anything but the scroller itself only hears it on the way down — and which
   * element scrolls is not this hook's business to know. Passive, so arming it
   * can never be what makes the strip scroll late.
   */
  const armScrollCancel = useCallback(() => {
    disarmScrollCancel();
    // Any scroll at all, including one still settling from a previous flick:
    // a press that begins on moving content is a press on something that is
    // going somewhere else, and iOS treats it as the scroll it interrupts.
    const onScroll = () => endPress();
    document.addEventListener("scroll", onScroll, {
      capture: true,
      passive: true,
    });
    releaseScrollWatch.current = () => {
      document.removeEventListener("scroll", onScroll, { capture: true });
    };
  }, [disarmScrollCancel, endPress]);

  const stopSuppressing = useCallback(() => {
    releaseSuppression.current?.();
    releaseSuppression.current = null;
  }, []);

  /**
   * Swallow the compatibility mouse events this one touch is about to
   * generate. Capture phase at the document, so nothing downstream — the
   * anchor, a menu item, or the outside-click dismissal — ever sees them.
   */
  const suppressTrailingMouseEvents = useCallback(() => {
    stopSuppressing();
    const swallow = (event: Event) => {
      event.preventDefault();
      event.stopPropagation();
      // `mousedown` is also what would move focus to the anchor and paint a
      // focus ring the moment the finger leaves, so cancelling it is what
      // keeps the release visually still.
      //
      // `click` is always last of the three, so seeing it means this touch's
      // tail is over: stand down immediately rather than staying armed for the
      // rest of the window, where a genuinely new tap could arrive.
      if (event.type === "click") stop();
    };
    const types = ["mousedown", "mouseup", "click"];
    for (const type of types) {
      document.addEventListener(type, swallow, true);
    }
    const timeout = window.setTimeout(() => stop(), TRAILING_CLICK_WINDOW_MS);
    function stop() {
      window.clearTimeout(timeout);
      for (const type of types) {
        document.removeEventListener(type, swallow, true);
      }
      releaseSuppression.current = null;
    }
    releaseSuppression.current = stop;
  }, [stopSuppressing]);

  const cancel = useCallback(() => {
    endPress();
    stopSuppressing();
  }, [endPress, stopSuppressing]);

  // A press still pending when the page goes away must not fire into a screen
  // that is no longer there, and must not leave input suppressed for whatever
  // is shown next.
  useEffect(() => {
    const onHidden = () => {
      if (document.visibilityState === "hidden") cancel();
    };
    document.addEventListener("visibilitychange", onHidden);
    window.addEventListener("pagehide", cancel);
    return () => {
      document.removeEventListener("visibilitychange", onHidden);
      window.removeEventListener("pagehide", cancel);
      if (timer.current !== null) window.clearTimeout(timer.current);
      releaseSuppression.current?.();
      releaseSuppression.current = null;
      releaseScrollWatch.current?.();
      releaseScrollWatch.current = null;
    };
  }, [cancel]);

  const onPointerDown = useCallback(
    (event: React.PointerEvent) => {
      // Mouse keeps the desktop contract: no hold-to-open, so right-click,
      // selection and the `⋯` button are exactly what they were. (A missing
      // pointerType — e.g. a synthetic event in tests — is treated as touch.)
      if (event.pointerType === "mouse") return;
      if (
        event.button !== undefined &&
        event.button !== 0 &&
        event.button !== -1
      )
        return;
      // A second finger while one is already down is a pinch or a two-finger
      // scroll. Neither is a hold.
      if (touchActive.current && pressPointerId.current !== event.pointerId) {
        endPress();
        return;
      }
      // A new press is also where any leftover suppression ends, so it can
      // never outlive the gesture that armed it.
      stopSuppressing();
      clearTimer();
      touchActive.current = true;
      held.current = false;
      setHolding(false);
      pressPointerId.current = event.pointerId;
      start.current = { x: event.clientX, y: event.clientY };
      armScrollCancel();
      timer.current = window.setTimeout(() => {
        timer.current = null;
        // Crossing the threshold only RECORDS the hold. Nothing is shown, and
        // nothing is opened until the finger lifts.
        held.current = true;
        setHolding(true);
      }, delayMs);
    },
    [armScrollCancel, clearTimer, endPress, delayMs, stopSuppressing],
  );

  const onPointerMove = useCallback(
    (event: React.PointerEvent) => {
      if (!touchActive.current || !start.current) return;
      if (
        pressPointerId.current !== null &&
        event.pointerId !== pressPointerId.current
      ) {
        return;
      }
      const moved = Math.hypot(
        event.clientX - start.current.x,
        event.clientY - start.current.y,
      );
      // Movement cancels AFTER the threshold too: a hold that turns into a
      // swipe is a scroll, and releasing out of it must open nothing.
      if (moved > LONG_PRESS_MOVE_TOLERANCE_PX) endPress();
    },
    [endPress],
  );

  const onPointerUp = useCallback(
    (event: React.PointerEvent) => {
      if (
        pressPointerId.current !== null &&
        event.pointerId !== pressPointerId.current
      ) {
        return;
      }
      const opens = held.current;
      endPress();
      // A release before the threshold, or after a cancel, is an ordinary tap:
      // the anchor handles it exactly as it always did.
      if (!opens) return;
      // The single path into the menu.
      suppressTrailingMouseEvents();
      onOpenMenu();
    },
    [endPress, onOpenMenu, suppressTrailingMouseEvents],
  );

  const onPointerCancel = useCallback(() => {
    cancel();
  }, [cancel]);

  const onContextMenu = useCallback(
    (event: React.MouseEvent) => {
      // Android Chrome raises `contextmenu` on a touch hold, and so does iOS
      // Safari. Cancel it, but never treat it as a way in: the menu opens on
      // release and only on release. The CSS callout suppression is what
      // actually stops WebKit's link preview and image menu.
      if (touchActive.current || held.current || menuOpen) {
        event.preventDefault();
      }
    },
    [menuOpen],
  );

  return {
    onPointerDown,
    onPointerMove,
    onPointerUp,
    onPointerCancel,
    onContextMenu,
    holding,
  };
}
