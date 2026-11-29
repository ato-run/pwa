import { describe, expect, it, vi } from "vitest";
import type { MouseEvent } from "react";

import { internalLinkProps } from "./internalLink";

function clickEvent(overrides: Partial<MouseEvent<HTMLAnchorElement>> = {}) {
  return {
    button: 0,
    metaKey: false,
    ctrlKey: false,
    shiftKey: false,
    altKey: false,
    preventDefault: vi.fn(),
    ...overrides,
  } as unknown as MouseEvent<HTMLAnchorElement>;
}

describe("internalLinkProps", () => {
  it("keeps a real href so the link stays copyable and openable in a new tab", () => {
    const { href } = internalLinkProps("/playground", vi.fn());
    expect(href).toBe("/playground");
  });

  it("takes over a plain left click and routes in-app instead of reloading", () => {
    const navigate = vi.fn();
    const event = clickEvent();
    internalLinkProps("/playground", navigate).onClick(event);
    expect(event.preventDefault).toHaveBeenCalled();
    expect(navigate).toHaveBeenCalledWith("/playground");
  });

  // A bare `<a href>` to an in-app route full-page-reloads this app, since
  // routing is pushState-based with no global anchor interception.
  it.each([
    ["meta (⌘-click)", { metaKey: true }],
    ["ctrl", { ctrlKey: true }],
    ["shift", { shiftKey: true }],
    ["alt", { altKey: true }],
    ["middle click", { button: 1 }],
  ])("leaves %s to the browser", (_label, overrides) => {
    const navigate = vi.fn();
    const event = clickEvent(overrides);
    internalLinkProps("/playground", navigate).onClick(event);
    expect(event.preventDefault).not.toHaveBeenCalled();
    expect(navigate).not.toHaveBeenCalled();
  });
});
