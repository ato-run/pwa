// @vitest-environment jsdom
/**
 * A scroll is not a hold.
 *
 * The gesture's other exits are about the POINTER — it moved too far, a second
 * finger arrived, WebKit cancelled it. None of them hear about the one thing
 * that most often ends a press on a horizontally scrolling launcher strip: the
 * strip scrolling. WebKit stops delivering `pointermove` to the target once it
 * decides a touch is a pan, and sends `pointercancel` only after deciding, so a
 * slow pan crosses the 300ms threshold first and the icon flashes.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createElement, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { act } from "react";

import {
  LONG_PRESS_DELAY_MS,
  useLongPressGesture,
} from "./useLongPressGesture";

let container: HTMLDivElement;
let root: Root | null = null;
let opened = 0;

/** A scroller inside the tile's ancestry, like the strip's own `.app-grid`. */
let scroller: HTMLDivElement;

function Harness() {
  const [, force] = useState(0);
  const gesture = useLongPressGesture(() => {
    opened += 1;
    force((n) => n + 1);
  });
  return createElement("div", {
    className: "tile",
    "data-holding": gesture.holding ? "true" : "false",
    onPointerDown: gesture.onPointerDown,
    onPointerMove: gesture.onPointerMove,
    onPointerUp: gesture.onPointerUp,
    onPointerCancel: gesture.onPointerCancel,
  });
}

const tile = () => container.querySelector(".tile") as HTMLElement;
const holding = () => tile().getAttribute("data-holding") === "true";

function pointer(type: string, init: PointerEventInit = {}) {
  return new window.PointerEvent(type, {
    bubbles: true,
    pointerId: 1,
    pointerType: "touch",
    clientX: 100,
    clientY: 100,
    ...init,
  });
}

async function press() {
  await act(async () => {
    tile().dispatchEvent(pointer("pointerdown"));
  });
}

async function reachThreshold() {
  await act(async () => {
    vi.advanceTimersByTime(LONG_PRESS_DELAY_MS + 1);
  });
}

/** `scroll` does not bubble, so this only reaches a capture listener. */
async function scroll(target: EventTarget = scroller) {
  await act(async () => {
    target.dispatchEvent(new window.Event("scroll", { bubbles: false }));
  });
}

beforeEach(async () => {
  vi.useFakeTimers();
  opened = 0;
  container = document.createElement("div");
  scroller = document.createElement("div");
  container.appendChild(scroller);
  document.body.appendChild(container);
  await act(async () => {
    root = createRoot(scroller);
    root.render(createElement(Harness));
  });
});

afterEach(() => {
  act(() => root?.unmount());
  root = null;
  container.remove();
  vi.useRealTimers();
});

describe("a scroll ends the press", () => {
  it("cancels a hold that has already been recognised", async () => {
    await press();
    await reachThreshold();
    expect(holding()).toBe(true);

    await scroll();
    expect(holding()).toBe(false);

    // ...and the release that follows the pan opens nothing.
    await act(async () => {
      tile().dispatchEvent(pointer("pointerup"));
    });
    expect(opened).toBe(0);
  });

  it("cancels a press that has not reached the threshold yet", async () => {
    await press();
    await scroll();
    await reachThreshold();
    expect(holding()).toBe(false);
    await act(async () => {
      tile().dispatchEvent(pointer("pointerup"));
    });
    expect(opened).toBe(0);
  });

  it("hears a scroll from a descendant scroller, not just the document", async () => {
    // The strip's row is the thing that scrolls, and `scroll` does not bubble:
    // a listener anywhere but the capture phase would never see this.
    await press();
    await scroll(scroller);
    await reachThreshold();
    expect(holding()).toBe(false);
  });

  it("still opens on a hold that never scrolled", async () => {
    await press();
    await reachThreshold();
    expect(holding()).toBe(true);
    await act(async () => {
      tile().dispatchEvent(pointer("pointerup"));
    });
    expect(opened).toBe(1);
  });

  it("stops listening once the press is over", async () => {
    // Armed per press, never left on the document: a scroll after the gesture
    // has ended belongs to nobody.
    const added: string[] = [];
    const removed: string[] = [];
    const add = document.addEventListener.bind(document);
    const remove = document.removeEventListener.bind(document);
    document.addEventListener = ((type: string, ...rest: unknown[]) => {
      if (type === "scroll") added.push(type);
      return (add as (...args: unknown[]) => void)(type, ...rest);
    }) as typeof document.addEventListener;
    document.removeEventListener = ((type: string, ...rest: unknown[]) => {
      if (type === "scroll") removed.push(type);
      return (remove as (...args: unknown[]) => void)(type, ...rest);
    }) as typeof document.removeEventListener;
    try {
      await press();
      expect(added).toHaveLength(1);
      await act(async () => {
        tile().dispatchEvent(pointer("pointerup"));
      });
      expect(removed).toHaveLength(1);
    } finally {
      document.addEventListener = add;
      document.removeEventListener = remove;
    }
  });

  it("arms a fresh watch for each press rather than stacking them", async () => {
    await press();
    await act(async () => {
      tile().dispatchEvent(pointer("pointerup"));
    });
    await press();
    await reachThreshold();
    expect(holding()).toBe(true);
    await scroll();
    expect(holding()).toBe(false);
  });
});
