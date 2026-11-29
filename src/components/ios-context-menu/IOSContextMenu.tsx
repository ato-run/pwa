/**
 * An iOS Home Screen style context menu, as an interaction primitive.
 *
 * What makes the iOS gesture feel like itself is that the SOURCE takes part in
 * the transition: the thing you pressed rises into a foreground layer, the
 * screen behind it recedes, and the menu emerges from the corner nearest it. A
 * panel that scales in from nowhere reads as a dropdown however it is styled.
 *
 *   0 Idle
 *   1 Press recognition — `useLongPressGesture`; movement, a second finger,
 *     `pointercancel` and page-hide all cancel it. Native callout, selection
 *     and image drag are suppressed on the trigger.
 *   2 Lift — the source is raised above the backdrop and scaled.
 *   3 Reveal — the backdrop dims and blurs; the menu springs from the corner
 *     nearest the source.
 *   4 Open — outside tap, Escape, or a choice dismisses.
 *   5 Return — reverse, faster than the opening.
 *
 * ## The icon is PREVIEWED, never cloned and never raised in place
 *
 * The first version rendered a COPY of the whole tile into the portal at the
 * measured rect. It looked wrong the moment it shipped: the copy re-laid out
 * inside a fixed box and landed as a second, misaligned icon on top of the
 * original. Cloning a live subtree and hoping it lays out identically in a
 * different containing block is not a thing that can be made reliable.
 *
 * The version after it raised the ORIGINAL where it stands. That works on a
 * page whose tiles are laid out by the document — and stops working the
 * moment the tile lives inside a sticky, horizontally scrolling strip, which
 * is its own stacking context: a child of it can never rise above a fixed
 * backdrop, however large its z-index. Raising the STRIP instead put the
 * strip's own background and box above the dim, which is the rounded frame
 * iOS Safari drew around the launcher (ato-pwa#370).
 *
 * So the foreground layer draws a PREVIEW of the icon alone — no tile, no
 * clone of a live subtree, no move of the original node. The caller hands in
 * two things: the element whose layout box is the anchor, and what to draw
 * over it. The preview is `aria-hidden` and takes no pointer events; the real
 * tile keeps its link, its gesture handlers and its place in the strip, and
 * is merely made invisible for exactly as long as the preview stands in for
 * it. The anchor's box is measured from `offsetWidth`/`offsetHeight` around
 * the rect's centre, so a lift already applied to the original is divided
 * out and the preview's own lift is the only transform in play.
 *
 * ## Motion
 *
 * `DESIGN.md` §10 forbids spring/bounce; that is overridden here deliberately
 * and on request, because the whole point of this component is the iOS feel,
 * which is a spring. The values are the brief's: stiffness 520, damping 38,
 * mass 0.65 — high damping, so it settles without a visible bounce.
 * `useReducedMotion` drops it to a plain fade.
 */
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "motion/react";

import { placeMenu, type MenuPlacement } from "./positioning";
import { useLongPressGesture } from "./useLongPressGesture";

/**
 * Where in the gesture the menu appears.
 *
 * `release` by explicit request: on a phone the finger covers the menu it just
 * opened, and the release then lands on whatever it uncovers. The LIFT still
 * happens at the threshold, so the gesture is acknowledged under the finger
 * the way iOS does. `threshold` gives the literal iOS ordering.
 */
export const REVEAL_ON: "release" | "threshold" = "release";

/** The brief's spring. High damping: it settles, it does not bounce. */
const SPRING = { type: "spring", stiffness: 520, damping: 38, mass: 0.65 } as const;

/**
 * Read the preference directly rather than through Motion's hook.
 *
 * Motion resolves reduced motion into a module-scope singleton at import time,
 * which makes it invisible to anything that changes the preference afterwards
 * — including a test. Owning the subscription keeps the behaviour observable
 * and lets one value drive both the animation config and `data-reduced`.
 */
function usePrefersReducedMotion(): boolean {
  const query = "(prefers-reduced-motion: reduce)";
  const [reduced, setReduced] = useState(() => {
    if (typeof window === "undefined" || !window.matchMedia) return false;
    return window.matchMedia(query).matches;
  });
  useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return;
    const list = window.matchMedia(query);
    const update = () => setReduced(list.matches);
    update();
    list.addEventListener?.("change", update);
    return () => list.removeEventListener?.("change", update);
  }, []);
  return reduced;
}

/** One short impact, when the platform actually has one to give. */
function tapHaptic(): void {
  // iOS Safari has no Vibration API, so this is a no-op there rather than a
  // pretence; Android Chrome and installed PWAs do have one.
  if (typeof navigator === "undefined") return;
  try {
    navigator.vibrate?.(8);
  } catch {
    // A user-activation or permissions-policy refusal is not worth surfacing.
  }
}

/** The anchor's box in viewport coordinates, with any lift divided out. */
interface Box {
  top: number;
  left: number;
  width: number;
  height: number;
}

/**
 * Measure an element's LAYOUT box, not its painted one.
 *
 * By the time the menu opens the icon is already lifted, and
 * `getBoundingClientRect()` reports the SCALED rect. Placing the preview on
 * that and then lifting the preview too would scale an already-scaled box.
 * `offsetWidth`/`offsetHeight` are layout values and ignore transforms, and a
 * transform about the default centre origin leaves the rect's centre where it
 * was — so the centre plus the layout size is the unlifted box.
 */
function layoutBox(element: HTMLElement): Box {
  const rect = element.getBoundingClientRect();
  const width = element.offsetWidth || rect.width;
  const height = element.offsetHeight || rect.height;
  return {
    top: rect.top + rect.height / 2 - height / 2,
    left: rect.left + rect.width / 2 - width / 2,
    width,
    height,
  };
}

/**
 * The lifted icon, drawn in the foreground layer.
 *
 * Owns the swap in both directions: the anchor goes invisible when this
 * mounts and visible again when it unmounts, which is AFTER the exit
 * animation has run. One of the two is on screen at every instant — never
 * both, never neither — so there is no double icon and no flash of the empty
 * tile while the menu closes.
 *
 * `visibility`, not `display`: the anchor must keep its box, or the strip
 * would reflow under the preview and the icon would return somewhere else.
 */
function SourcePreview({
  anchorRef,
  box,
  reduced,
  children,
}: {
  anchorRef: RefObject<HTMLElement | null>;
  box: Box;
  reduced: boolean;
  children: ReactNode;
}) {
  useLayoutEffect(() => {
    const anchor = anchorRef.current;
    if (!anchor) return;
    const previous = anchor.style.visibility;
    anchor.style.visibility = "hidden";
    return () => {
      anchor.style.visibility = previous;
    };
  }, [anchorRef]);

  return (
    <motion.div
      className="ios-ctx-preview"
      style={{
        top: box.top,
        left: box.left,
        width: box.width,
        height: box.height,
        // The one number an app icon's size, radius and type scale are all
        // derived from. Set from the MEASURED box, so the preview matches
        // whatever the tile is actually rendering at this breakpoint.
        ["--app-icon-size" as string]: `${box.width}px`,
      }}
      // Already lifted when the menu opens, so the preview appears at the
      // lift rather than animating up into it; it settles back on the way
      // out. The values are `.ios-ctx[data-lifted] .app-icon`'s.
      initial={reduced ? { scale: 1, y: 0 } : { scale: 1.045, y: -2 }}
      animate={reduced ? { scale: 1, y: 0 } : { scale: 1.045, y: -2 }}
      exit={{ scale: 1, y: 0 }}
      transition={reduced ? { duration: 0 } : SPRING}
      aria-hidden
    >
      {children}
    </motion.div>
  );
}

export interface IOSContextMenuProps {
  /** The tile. Left exactly where it is — never cloned, never moved. */
  children: ReactNode;
  /** The menu's rows. Rendered only while open. */
  content: (close: () => void) => ReactNode;
  /** The menu's accessible name. */
  label: string;
  /** Opened without the gesture — the `⋯` button and the keyboard. */
  open: boolean;
  onOpenChange: (open: boolean) => void;
  className?: string;
  /**
   * Turn every way in off, without unmounting.
   *
   * For a surface that temporarily means something else — the home screen in
   * edit mode, where a press starts a drag and the tile is a thing being
   * arranged rather than a thing being acted on. Kept as a prop rather than
   * having the caller stop rendering this component, because unmounting it
   * mid-gesture would tear the source out from under an exit animation and
   * flicker the tile.
   *
   * The gesture hook itself is untouched: it still runs, it is simply not
   * wired to anything while this is true.
   */
  disabled?: boolean;
  /**
   * The element the foreground preview stands in for.
   *
   * Its LAYOUT box is the anchor, and it is the element made invisible while
   * the preview is up. The caller names it rather than this component looking
   * for, say, the first `.app-icon`: a tile's icon can be a drawn square, an
   * `<img>` over that square, or a stack of both, and picking one by class
   * would find a different node in each case.
   */
  previewAnchorRef?: RefObject<HTMLElement | null>;
  /**
   * What the foreground layer draws over the anchor.
   *
   * Rendered inside a box that carries the anchor's measured size as
   * `--app-icon-size`, so an icon styled from that variable comes out at the
   * size, radius and type scale it actually has on screen — not at whatever
   * `size` prop the tile happened to pass.
   *
   * Without both this and `previewAnchorRef` the menu simply opens with no
   * preview, which is the right behaviour for a source that is not an icon.
   */
  preview?: ReactNode;
}

export default function IOSContextMenu({
  children,
  content,
  label,
  open,
  onOpenChange,
  className,
  disabled = false,
  previewAnchorRef,
  preview,
}: IOSContextMenuProps) {
  const menuId = useId();
  const sourceRef = useRef<HTMLDivElement | null>(null);
  const measureRef = useRef<HTMLDivElement | null>(null);
  const [placement, setPlacement] = useState<MenuPlacement | null>(null);
  const [previewBox, setPreviewBox] = useState<Box | null>(null);
  const hasPreview = preview != null;
  const reduced = usePrefersReducedMotion();

  const close = useCallback(() => onOpenChange(false), [onOpenChange]);

  const openFromGesture = useCallback(() => {
    tapHaptic();
    onOpenChange(true);
  }, [onOpenChange]);

  const gesture = useLongPressGesture(openFromGesture, { menuOpen: open });

  // While disabled the menu is closed no matter what the caller's state says,
  // so a menu that was open when the surface changed mode cannot survive into
  // it. The caller is told, so its own state does not drift out of step.
  useEffect(() => {
    if (disabled && open) onOpenChange(false);
  }, [disabled, open, onOpenChange]);
  const isOpen = open && !disabled;

  // The lift is the threshold's acknowledgement even when the menu waits for
  // the release, so the finger gets an answer when iOS would give one.
  // Neither half of it applies while disabled: no press is being recognised.
  const lifted = !disabled && (isOpen || gesture.holding);

  // Whether the foreground layer is standing in for the source right now.
  //
  // While it is, the source must NOT also be lifted: its icon is invisible, so
  // an in-place raise would push the rest of the tile — the name — above the
  // backdrop, leaving a bright label with no icon under it. The raise belongs
  // to the hold, which happens before any backdrop exists.
  const previewShown =
    isOpen && hasPreview && previewAnchorRef != null && previewBox != null;

  // Measure before paint, so the menu is never painted in the wrong place and
  // then moved to the right one.
  useLayoutEffect(() => {
    if (!isOpen) {
      setPlacement(null);
      setPreviewBox(null);
      return;
    }
    const anchor = previewAnchorRef?.current ?? null;
    setPreviewBox(hasPreview && anchor ? layoutBox(anchor) : null);
    const source = sourceRef.current;
    const menu = measureRef.current;
    if (!source || !menu) return;
    const rect = source.getBoundingClientRect();
    setPlacement(
      placeMenu({
        source: {
          top: rect.top,
          left: rect.left,
          width: rect.width,
          height: rect.height,
        },
        menu: { width: menu.offsetWidth, height: menu.offsetHeight },
        viewport: { width: window.innerWidth, height: window.innerHeight },
      }),
    );
    // `hasPreview`, not `preview`: the node is a fresh element object on every
    // render of the caller, and depending on it would re-measure (and so
    // re-render) on every unrelated parent update.
  }, [isOpen, hasPreview, previewAnchorRef]);

  // Escape, and a scroll or resize that would strand the menu away from its
  // source. Dismiss rather than chase: a menu that follows a scrolling tile is
  // not what the gesture promised.
  useEffect(() => {
    if (!isOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") close();
    };
    document.addEventListener("keydown", onKey);
    window.addEventListener("scroll", close, { passive: true, capture: true });
    window.addEventListener("resize", close);
    // The preview is placed in viewport coordinates, so anything that moves
    // the visual viewport under it — a rotation, the URL bar collapsing, a
    // pinch-zoom — strands it away from the icon it stands in for. iOS Safari
    // does several of those WITHOUT firing `resize` on the window.
    const viewport = window.visualViewport;
    viewport?.addEventListener("resize", close);
    viewport?.addEventListener("scroll", close);
    return () => {
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("scroll", close, { capture: true });
      window.removeEventListener("resize", close);
      viewport?.removeEventListener("resize", close);
      viewport?.removeEventListener("scroll", close);
    };
  }, [isOpen, close]);

  return (
    <div
      className={`ios-ctx${className ? ` ${className}` : ""}`}
      data-open={isOpen ? "true" : "false"}
      data-lifted={lifted ? "true" : "false"}
      data-preview={previewShown ? "true" : "false"}
    >
      {/* The source, left where it is. `layout` is deliberately NOT used: the
          tile must not animate its position in the grid, only its scale —
          and once the menu is open the foreground preview carries the lift,
          so nothing here has to escape the strip's stacking context. */}
      <motion.div
        ref={sourceRef}
        className="ios-ctx-source"
        animate={
          reduced || previewShown
            ? { scale: 1, y: 0 }
            : { scale: lifted ? 1.06 : 1, y: lifted ? -3 : 0 }
        }
        transition={reduced ? { duration: 0 } : SPRING}
        onPointerDown={disabled ? undefined : gesture.onPointerDown}
        onPointerMove={disabled ? undefined : gesture.onPointerMove}
        onPointerUp={disabled ? undefined : gesture.onPointerUp}
        onPointerCancel={disabled ? undefined : gesture.onPointerCancel}
        onContextMenu={(event) => {
          // Edit mode: a press is a drag, so there is no menu to open and the
          // native one must not appear in its place either.
          if (disabled) {
            event.preventDefault();
            return;
          }
          // A pointer device opens the menu the way its platform says to:
          // right-click. The tile has no visible `⋯` any more, so this is the
          // desktop entry point, and the native menu is replaced rather than
          // shown alongside ours.
          //
          // Touch still goes through the gesture: a touch-driven `contextmenu`
          // is the callout we suppress, never a way in.
          // The gesture cancels this when a touch hold is behind it or the
          // menu is already open. If it did, that was the callout being
          // suppressed and there is nothing more to do.
          gesture.onContextMenu(event);
          if (event.defaultPrevented) return;
          event.preventDefault();
          onOpenChange(true);
        }}
        onKeyDown={(event) => {
          if (disabled) return;
          // The keyboard equivalent of right-click, on both platforms'
          // conventions. Removing the `⋯` button removed the only thing a
          // keyboard could reach, and a menu no keyboard can open is not a
          // menu.
          if (
            event.key === "ContextMenu" ||
            (event.shiftKey && event.key === "F10")
          ) {
            event.preventDefault();
            onOpenChange(true);
          }
        }}
        onDragStart={(event) => event.preventDefault()}
        aria-haspopup={disabled ? undefined : "menu"}
        aria-expanded={disabled ? undefined : isOpen}
        aria-controls={isOpen ? menuId : undefined}
      >
        {children}
      </motion.div>

      {createPortal(
        <AnimatePresence>
          {isOpen ? (
            <div
              className="ios-ctx-layer"
              key="layer"
              // Observable, so "did reduced motion take effect" is a fact a
              // test can read rather than a claim about a CSS media query.
              data-reduced={reduced ? "true" : "false"}
            >
              {/* The screen recedes. Also the outside-tap target — one element
                  for both, so there is no invisible second surface to get out
                  of step with it. */}
              <motion.div
                className="ios-ctx-backdrop"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: reduced ? 0 : 0.22, ease: [0.2, 0.8, 0.2, 1] }}
                onPointerDown={close}
                aria-hidden
              />

              {/* Between the dim and the menu: the icon the finger is on is
                  the one thing the dim must not cover. */}
              {previewShown && previewBox && previewAnchorRef ? (
                <SourcePreview
                  anchorRef={previewAnchorRef}
                  box={previewBox}
                  reduced={reduced}
                >
                  {preview}
                </SourcePreview>
              ) : null}

              <motion.div
                ref={measureRef}
                id={menuId}
                role="menu"
                aria-label={label}
                className="ios-ctx-menu"
                style={
                  placement
                    ? {
                        top: placement.top,
                        left: placement.left,
                        transformOrigin: `${placement.originX} ${placement.originY}`,
                      }
                    : // The first pass exists only to be measured. Hidden, so
                      // it is never painted at the wrong coordinates.
                      { top: 0, left: 0, visibility: "hidden" }
                }
                initial={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.92, y: 6 }}
                animate={
                  placement
                    ? reduced
                      ? { opacity: 1 }
                      : { opacity: 1, scale: 1, y: 0 }
                    : {}
                }
                exit={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.96, y: 2 }}
                transition={
                  reduced
                    ? { duration: 0 }
                    : { ...SPRING, opacity: { duration: 0.12, ease: "easeOut" } }
                }
              >
                {content(close)}
              </motion.div>
            </div>
          ) : null}
        </AnimatePresence>,
        document.body,
      )}
    </div>
  );
}
