// @vitest-environment jsdom
/**
 * The primitive's own contract, independent of My Apps.
 *
 * What makes this iOS rather than a dropdown is that the SOURCE takes part:
 * it lifts, the screen behind it recedes, and the menu grows from the corner
 * nearest it. These pin that, plus the accessibility and reduced-motion
 * behaviour that a purely visual test would miss.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createElement, useRef, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { act } from "react";

import IOSContextMenu from "./IOSContextMenu";

let container: HTMLDivElement;
let root: Root | null = null;

const source = () =>
  container.querySelector(".ios-ctx-source") as HTMLElement;

/**
 * The anchor's painted rect, as a lifted icon reports it.
 *
 * The component divides the lift back out of it, so the numbers here are
 * deliberately NOT the layout box: 72px of layout scaled by 1.045 about its
 * centre is 75.24px, centred on (136, 236). jsdom measures everything as 0,
 * so without this there is nothing to get wrong and nothing to prove.
 */
const LIFTED_RECT = {
  top: 236 - 75.24 / 2,
  left: 136 - 75.24 / 2,
  width: 75.24,
  height: 75.24,
};
const LAYOUT_SIZE = 72;

function stubAnchorGeometry(anchor: HTMLElement) {
  anchor.getBoundingClientRect = () =>
    ({
      ...LIFTED_RECT,
      right: LIFTED_RECT.left + LIFTED_RECT.width,
      bottom: LIFTED_RECT.top + LIFTED_RECT.height,
      x: LIFTED_RECT.left,
      y: LIFTED_RECT.top,
      toJSON: () => ({}),
    }) as DOMRect;
  Object.defineProperty(anchor, "offsetWidth", {
    configurable: true,
    value: LAYOUT_SIZE,
  });
  Object.defineProperty(anchor, "offsetHeight", {
    configurable: true,
    value: LAYOUT_SIZE,
  });
}

const anchor = () => container.querySelector(".icon-anchor") as HTMLElement;

function Harness() {
  const [open, setOpen] = useState(false);
  const iconRef = useRef<HTMLSpanElement | null>(null);
  const icon = createElement("span", { className: "app-icon" }, "2");
  return createElement(
    "div",
    null,
    createElement(IOSContextMenu, {
      label: "Actions for 2048",
      open,
      onOpenChange: setOpen,
      content: () => createElement("button", { type: "button" }, "Share"),
      previewAnchorRef: iconRef,
      preview: icon,
      children: createElement(
        "a",
        { href: "https://example.test/", className: "face" },
        createElement(
          "span",
          {
            className: "icon-anchor",
            // Annotated: an unannotated ref callback is inferred as
            // returning a cleanup function, which TS then cannot resolve.
            ref: (node: HTMLSpanElement | null): void => {
              iconRef.current = node;
              if (node) stubAnchorGeometry(node);
            },
          },
          icon,
        ),
        "2048",
      ),
    }),
    createElement(
      "button",
      { type: "button", className: "ellipsis", onClick: () => setOpen(true) },
      "More",
    ),
  );
}

async function mount(reduced = false) {
  window.matchMedia = ((query: string) => ({
    matches: reduced && query.includes("prefers-reduced-motion"),
    media: query,
    addEventListener() {},
    removeEventListener() {},
    addListener() {},
    removeListener() {},
    dispatchEvent: () => false,
    onchange: null,
  })) as unknown as typeof window.matchMedia;
  await act(async () => {
    root = createRoot(container);
    root.render(createElement(Harness));
  });
  await act(async () => {
    await Promise.resolve();
  });
}

beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
});

afterEach(() => {
  act(() => root?.unmount());
  root = null;
  container.remove();
});

describe("the source takes part in the transition", () => {
  it("shows no menu, backdrop or preview while idle", async () => {
    await mount();
    expect(document.querySelector(".ios-ctx-menu")).toBeNull();
    expect(document.querySelector(".ios-ctx-backdrop")).toBeNull();
    expect(document.querySelector(".ios-ctx-preview")).toBeNull();
    expect(anchor().style.visibility).toBe("");
    expect(
      container.querySelector('.ios-ctx[data-lifted="true"]'),
    ).toBeNull();
  });

  it("lifts the source, dims the screen and names the menu when open", async () => {
    await mount();
    await act(async () => {
      (container.querySelector(".ellipsis") as HTMLButtonElement).click();
    });

    expect(container.querySelector('.ios-ctx[data-lifted="true"]')).not.toBeNull();
    expect(document.querySelector(".ios-ctx-backdrop")).not.toBeNull();
    // The icon is drawn in the foreground layer...
    const previews = document.querySelectorAll(".ios-ctx-preview");
    expect(previews).toHaveLength(1);
    expect(previews[0].querySelector(".app-icon")).not.toBeNull();
    expect(previews[0].getAttribute("aria-hidden")).toBe("true");
    // ...and the original keeps its place in the document, invisible rather
    // than removed, so nothing re-lays out under it.
    expect(container.querySelector(".ios-ctx-source .face")).not.toBeNull();
    expect(anchor().style.visibility).toBe("hidden");
    expect(anchor().isConnected).toBe(true);
    // ...and it is NOT also raised in place. With the icon invisible, an
    // in-place raise would push the rest of the tile — the name — above the
    // dim, leaving a bright label with no icon under it.
    expect(
      container.querySelector('.ios-ctx[data-preview="true"]'),
    ).not.toBeNull();

    const menu = document.querySelector(".ios-ctx-menu") as HTMLElement;
    expect(menu.getAttribute("role")).toBe("menu");
    expect(menu.getAttribute("aria-label")).toBe("Actions for 2048");
    const source = container.querySelector(".ios-ctx-source") as HTMLElement;
    expect(source.getAttribute("aria-expanded")).toBe("true");
    expect(source.getAttribute("aria-controls")).toBe(menu.id);
  });

  it("draws the preview over the icon's LAYOUT box, not its lifted rect", async () => {
    // The anchor is already lifted when the menu opens. Placing the preview on
    // the painted rect and then lifting the preview too would scale an
    // already-scaled box — the double transform that a clone-and-place
    // implementation cannot avoid.
    await mount();
    await act(async () => {
      (container.querySelector(".ellipsis") as HTMLButtonElement).click();
    });
    const preview = document.querySelector(".ios-ctx-preview") as HTMLElement;
    expect(preview.style.width).toBe("72px");
    expect(preview.style.height).toBe("72px");
    expect(preview.style.left).toBe("100px");
    expect(preview.style.top).toBe("200px");
    // The one number an icon's size, radius and type scale are derived from,
    // taken from the measurement rather than from the caller's `size` prop.
    expect(preview.style.getPropertyValue("--app-icon-size")).toBe("72px");
  });

  it("orders the foreground layer backdrop → preview → menu", async () => {
    await mount();
    await act(async () => {
      (container.querySelector(".ellipsis") as HTMLButtonElement).click();
    });
    const layer = document.querySelector(".ios-ctx-layer") as HTMLElement;
    const classes = Array.from(layer.children).map((child) =>
      child.className.split(" ").find((name) => name.startsWith("ios-ctx-")),
    );
    expect(classes).toEqual([
      "ios-ctx-backdrop",
      "ios-ctx-preview",
      "ios-ctx-menu",
    ]);
  });

  it("never shows the icon twice, and never shows it nowhere", async () => {
    await mount();
    await act(async () => {
      (container.querySelector(".ellipsis") as HTMLButtonElement).click();
    });
    await act(async () => {
      (document.querySelector(".ios-ctx-backdrop") as HTMLElement).dispatchEvent(
        new window.PointerEvent("pointerdown", { bubbles: true }),
      );
    });
    // Dismissed, but AnimatePresence keeps the layer through its exit. For as
    // long as the preview stands there the original must stay hidden, or the
    // closing menu flashes two icons.
    if (document.querySelector(".ios-ctx-preview")) {
      expect(document.querySelectorAll(".ios-ctx-preview")).toHaveLength(1);
      expect(anchor().style.visibility).toBe("hidden");
    } else {
      expect(anchor().style.visibility).toBe("");
    }
  });

  it("leaves no hidden icon behind when it unmounts mid-gesture", async () => {
    await mount();
    const held = anchor();
    await act(async () => {
      (container.querySelector(".ellipsis") as HTMLButtonElement).click();
    });
    expect(held.style.visibility).toBe("hidden");
    act(() => root?.unmount());
    root = null;
    // The node is detached with the tree, but its inline style is restored on
    // the way out: nothing survives a teardown holding the icon invisible.
    expect(held.style.visibility).toBe("");
    expect(document.querySelector(".ios-ctx-preview")).toBeNull();
  });

  it("grows from a corner, not from nowhere", async () => {
    await mount();
    await act(async () => {
      (container.querySelector(".ellipsis") as HTMLButtonElement).click();
    });
    const menu = document.querySelector(".ios-ctx-menu") as HTMLElement;
    // jsdom measures everything as 0, so the exact corner is the positioner's
    // business (covered in positioning.test.ts). What matters here is that a
    // transform-origin is applied at all: a menu that scales from its centre
    // reads as a dropdown.
    expect(menu.style.transformOrigin).toMatch(/^(left|right) (top|bottom)$/);
    expect(menu.style.position).toBe("");
  });

  it("dismisses on the backdrop and on Escape", async () => {
    await mount();
    await act(async () => {
      (container.querySelector(".ellipsis") as HTMLButtonElement).click();
    });
    await act(async () => {
      (document.querySelector(".ios-ctx-backdrop") as HTMLElement).dispatchEvent(
        new window.PointerEvent("pointerdown", { bubbles: true }),
      );
    });
    // AnimatePresence keeps the node mounted through its exit animation, so
    // "dismissed" is a state question at this instant, not a DOM-presence one.
    expect(source().getAttribute("aria-expanded")).toBe("false");

    await act(async () => {
      (container.querySelector(".ellipsis") as HTMLButtonElement).click();
    });
    expect(source().getAttribute("aria-expanded")).toBe("true");
    await act(async () => {
      document.dispatchEvent(
        new window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
      );
    });
    expect(source().getAttribute("aria-expanded")).toBe("false");
  });

  it("opens on the keyboard's context-menu key and on Shift+F10", async () => {
    // Removing the visible `⋯` removed the only thing a keyboard could reach.
    // A menu no keyboard can open is not a menu, so the platform-standard
    // equivalents of right-click have to work.
    for (const init of [
      { key: "ContextMenu" },
      { key: "F10", shiftKey: true },
    ]) {
      await mount();
      const event = new window.KeyboardEvent("keydown", {
        ...init,
        bubbles: true,
        cancelable: true,
      });
      await act(async () => {
        source().dispatchEvent(event);
      });
      expect(source().getAttribute("aria-expanded")).toBe("true");
      expect(event.defaultPrevented).toBe(true);
      act(() => root?.unmount());
      root = null;
      container.remove();
      container = document.createElement("div");
      document.body.appendChild(container);
    }
  });

  it("marks the layer reduced when the viewer asked for less motion", async () => {
    await mount(true);
    await act(async () => {
      (container.querySelector(".ellipsis") as HTMLButtonElement).click();
    });
    expect(
      document.querySelector('.ios-ctx-layer[data-reduced="true"]'),
    ).not.toBeNull();
  });

  it("keeps the layer animated when they did not", async () => {
    await mount(false);
    await act(async () => {
      (container.querySelector(".ellipsis") as HTMLButtonElement).click();
    });
    expect(
      document.querySelector('.ios-ctx-layer[data-reduced="false"]'),
    ).not.toBeNull();
  });
});
