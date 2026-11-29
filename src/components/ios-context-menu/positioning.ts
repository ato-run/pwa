/**
 * Where the menu goes, and what it grows out of.
 *
 * Two jobs, both of which have to be decided before the reveal animates: which
 * side of the source the menu sits on, and which corner it scales out of. On
 * iOS the menu appears to emerge FROM the icon, and the thing that sells it is
 * that `transform-origin` is the corner nearest the source — a menu below and
 * left of an icon grows from its top-left, not from its centre.
 *
 * Pure and viewport-agnostic so the rule is testable without a browser: every
 * input is measured by the caller and passed in.
 */

export interface Rect {
  top: number;
  left: number;
  width: number;
  height: number;
}

export type MenuSide = "top" | "bottom";
export type MenuAlign = "start" | "end";

export interface MenuPlacement {
  side: MenuSide;
  align: MenuAlign;
  /** Viewport coordinates for the menu's own top-left. */
  top: number;
  left: number;
  /** `transform-origin`, as the corner nearest the source. */
  originX: "left" | "right";
  originY: "top" | "bottom";
}

/** Breathing room between the menu and the source it belongs to. */
export const MENU_GAP_PX = 10;
/** How close the menu may come to the edge of the screen. */
export const SAFE_INSET_PX = 12;

function clamp(value: number, min: number, max: number): number {
  if (max < min) return min;
  return Math.min(max, Math.max(min, value));
}

/**
 * Below the source when it fits, above when it does not, and whichever side
 * has more room when neither fits — the menu is never pushed off-screen and
 * never covers the icon it belongs to if that can be avoided.
 */
export function placeMenu(input: {
  source: Rect;
  menu: { width: number; height: number };
  viewport: { width: number; height: number };
  /** Insets from a notch / home indicator, when the caller knows them. */
  safeArea?: { top?: number; bottom?: number; left?: number; right?: number };
}): MenuPlacement {
  const { source, menu, viewport } = input;
  const safeTop = SAFE_INSET_PX + (input.safeArea?.top ?? 0);
  const safeBottom = SAFE_INSET_PX + (input.safeArea?.bottom ?? 0);
  const safeLeft = SAFE_INSET_PX + (input.safeArea?.left ?? 0);
  const safeRight = SAFE_INSET_PX + (input.safeArea?.right ?? 0);

  const sourceBottom = source.top + source.height;
  const roomBelow = viewport.height - safeBottom - (sourceBottom + MENU_GAP_PX);
  const roomAbove = source.top - MENU_GAP_PX - safeTop;

  const side: MenuSide =
    roomBelow >= menu.height || roomBelow >= roomAbove ? "bottom" : "top";

  const top =
    side === "bottom"
      ? sourceBottom + MENU_GAP_PX
      : source.top - MENU_GAP_PX - menu.height;

  // Prefer aligning the menu's leading edge with the source's, so the two read
  // as one object. Flip to trailing alignment when that would overflow.
  const startLeft = source.left;
  const endLeft = source.left + source.width - menu.width;
  const maxLeft = viewport.width - safeRight - menu.width;
  const align: MenuAlign =
    startLeft <= maxLeft || startLeft <= endLeft ? "start" : "end";

  const left = clamp(align === "start" ? startLeft : endLeft, safeLeft, maxLeft);

  return {
    side,
    align,
    top: clamp(top, safeTop, Math.max(safeTop, viewport.height - safeBottom - menu.height)),
    left,
    // The corner nearest the source: a menu below grows downward from its top
    // edge, a menu above grows upward from its bottom edge.
    // If the menu's centre sits LEFT of the source's, the source is off the
    // menu's right edge, so that is the corner it should grow from.
    originX:
      left + menu.width / 2 <= source.left + source.width / 2
        ? "right"
        : "left",
    originY: side === "bottom" ? "top" : "bottom",
  };
}
