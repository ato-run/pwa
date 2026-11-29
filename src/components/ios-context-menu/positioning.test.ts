import { describe, expect, it } from "vitest";

import { MENU_GAP_PX, SAFE_INSET_PX, placeMenu } from "./positioning";

const viewport = { width: 390, height: 844 };
const menu = { width: 180, height: 160 };

describe("menu placement", () => {
  it("sits below the source and grows from its top edge when there is room", () => {
    const source = { top: 120, left: 24, width: 72, height: 72 };
    const p = placeMenu({ source, menu, viewport });
    expect(p.side).toBe("bottom");
    expect(p.top).toBe(source.top + source.height + MENU_GAP_PX);
    expect(p.originY).toBe("top");
  });

  it("flips above the source when there is no room below", () => {
    const source = { top: 760, left: 24, width: 72, height: 72 };
    const p = placeMenu({ source, menu, viewport });
    expect(p.side).toBe("top");
    expect(p.top).toBe(source.top - MENU_GAP_PX - menu.height);
    // Growing upward means the origin is the menu's BOTTOM edge.
    expect(p.originY).toBe("bottom");
  });

  it("never crosses the safe inset on the trailing edge", () => {
    // An icon in the last column: leading alignment would overflow.
    const source = { top: 120, left: 320, width: 72, height: 72 };
    const p = placeMenu({ source, menu, viewport });
    expect(p.left + menu.width).toBeLessThanOrEqual(viewport.width - SAFE_INSET_PX);
    expect(p.left).toBeGreaterThanOrEqual(SAFE_INSET_PX);
    // ...and it grows from the corner nearest that icon.
    expect(p.originX).toBe("right");
  });

  it("never crosses the safe inset on the leading edge", () => {
    const source = { top: 120, left: 0, width: 72, height: 72 };
    const p = placeMenu({ source, menu, viewport });
    expect(p.left).toBeGreaterThanOrEqual(SAFE_INSET_PX);
    expect(p.originX).toBe("left");
  });

  it("respects a notch and a home indicator", () => {
    const source = { top: 700, left: 24, width: 72, height: 72 };
    const p = placeMenu({
      source, menu, viewport,
      safeArea: { top: 47, bottom: 34 },
    });
    // Below would collide with the home indicator, so it flips up and clears
    // the notch.
    expect(p.side).toBe("top");
    expect(p.top).toBeGreaterThanOrEqual(SAFE_INSET_PX + 47);
  });

  it("keeps a menu taller than the viewport on screen rather than off it", () => {
    const source = { top: 400, left: 24, width: 72, height: 72 };
    const p = placeMenu({
      source,
      menu: { width: 180, height: 900 },
      viewport,
    });
    expect(p.top).toBeGreaterThanOrEqual(SAFE_INSET_PX);
    expect(p.left).toBeGreaterThanOrEqual(SAFE_INSET_PX);
  });
});
