// @vitest-environment jsdom
//
// The Add tile is one more tile in the Library grid: drawn like an app, always
// last, and carrying the ways the host enabled to add one.
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";

import AddAppTile from "./AddAppTile";
import type { LibraryAddSource } from "./addAppSources";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root | null = null;

async function mount(
  sources: readonly LibraryAddSource[],
  onImport: () => void,
): Promise<void> {
  container = document.createElement("div");
  document.body.appendChild(container);
  await act(async () => {
    root = createRoot(container);
    root.render(<AddAppTile sources={sources} onImport={onImport} />);
  });
}

afterEach(() => {
  act(() => root?.unmount());
  root = null;
  container?.remove();
});

describe("the add tile", () => {
  it("draws the same tile classes as an app", async () => {
    await mount([{ kind: "import" }], () => {});
    const tile = container.querySelector(".app-tile-add")!;
    expect(tile).toBeTruthy();
    expect(tile.querySelector(".app-tile-add-glyph")).toBeTruthy();
    expect(tile.querySelector(".app-tile-name")?.textContent).toBe("Add App");
  });

  it("acts directly when there is exactly one way", async () => {
    const onImport = vi.fn();
    await mount([{ kind: "import" }], onImport);
    expect(container.querySelector(".app-tile-add")?.tagName).toBe("BUTTON");
    await act(async () => {
      (container.querySelector(".app-tile-add") as HTMLElement).click();
    });
    expect(onImport).toHaveBeenCalledOnce();
    expect(container.querySelector('[role="menu"]')).toBeNull();
  });

  it("links straight out when the only way is an https link", async () => {
    await mount(
      [{ kind: "link", id: "discover", label: "Discover", url: "https://ato.run/discover" }],
      () => {},
    );
    const link = container.querySelector(".app-tile-add") as HTMLAnchorElement;
    expect(link.tagName).toBe("A");
    expect(link.getAttribute("href")).toBe("https://ato.run/discover");
    expect(link.getAttribute("target")).toBe("_blank");
    expect(link.getAttribute("rel")).toBe("noopener noreferrer");
  });

  it("opens a menu of the ways when the host enabled several", async () => {
    const onImport = vi.fn();
    await mount(
      [
        { kind: "import" },
        { kind: "link", id: "discover", label: "ato.run Discover", url: "https://ato.run/discover" },
        { kind: "link", id: "hub", label: "Capsule Hub", url: "https://hub.example.invalid/" },
      ],
      onImport,
    );
    await act(async () => {
      (container.querySelector(".app-tile-add") as HTMLElement).click();
    });

    const menu = container.querySelector('[role="menu"]')!;
    expect(menu).toBeTruthy();
    expect(
      container.querySelector(".app-tile-add")?.getAttribute("aria-expanded"),
    ).toBe("true");

    const links = Array.from(menu.querySelectorAll<HTMLAnchorElement>("a[role='menuitem']"));
    expect(links.map((link) => link.textContent?.trim())).toEqual([
      "ato.run Discover",
      "Capsule Hub",
    ]);
    for (const link of links) {
      expect(link.target).toBe("_blank");
      expect(link.rel).toBe("noopener noreferrer");
    }

    await act(async () => {
      (menu.querySelector("button[role='menuitem']") as HTMLElement).click();
    });
    expect(onImport).toHaveBeenCalledOnce();
    expect(container.querySelector('[role="menu"]')).toBeNull();
  });

  describe("keeps the menu on screen on a narrow viewport", () => {
    const several: readonly LibraryAddSource[] = [
      { kind: "import" },
      { kind: "link", id: "discover", label: "ato.run Discover", url: "https://ato.run/discover" },
    ];
    // jsdom has no layout: give the menu the box a phone would draw for a tile
    // in the given column (the menu is 176px wide, centred under the tile).
    function placeMenuAt(left: number, viewport = 390) {
      // jsdom's clientWidth is 0, so the tile falls back to innerWidth.
      Object.defineProperty(window, "innerWidth", { configurable: true, writable: true, value: viewport });
      vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
        if (this.classList.contains("app-tile-add-menu")) {
          return { left, right: left + 176, top: 0, bottom: 0, width: 176, height: 120, x: left, y: 0, toJSON() {} } as DOMRect;
        }
        return { left: 0, right: 0, top: 0, bottom: 0, width: 0, height: 0, x: 0, y: 0, toJSON() {} } as DOMRect;
      });
    }
    const initialInnerWidth = window.innerWidth;
    afterEach(() => {
      vi.restoreAllMocks();
      Object.defineProperty(window, "innerWidth", { configurable: true, writable: true, value: initialInnerWidth });
    });

    async function openMenu(): Promise<HTMLElement> {
      await mount(several, () => {});
      await act(async () => {
        (container.querySelector(".app-tile-add") as HTMLElement).click();
      });
      return container.querySelector<HTMLElement>(".app-tile-add-menu")!;
    }

    it("moves right when the tile is in the first column", async () => {
      placeMenuAt(-44);
      const menu = await openMenu();
      expect(menu.style.transform).toBe("translateX(calc(-50% + 56px))");
    });

    it("moves left when the tile is in the last column", async () => {
      placeMenuAt(260);
      const menu = await openMenu();
      expect(menu.style.transform).toBe("translateX(calc(-50% + -58px))");
    });

    it("stays centred when it already fits", async () => {
      placeMenuAt(100);
      const menu = await openMenu();
      expect(menu.style.transform).toBe("");
    });
  });

  it("takes focus into the menu and closes on Escape, back on the tile", async () => {
    await mount(
      [
        { kind: "import" },
        { kind: "link", id: "hub", label: "Capsule Hub", url: "https://hub.example.invalid/" },
      ],
      () => {},
    );
    const tile = container.querySelector(".app-tile-add") as HTMLButtonElement;
    await act(async () => tile.click());

    const rows = Array.from(
      container.querySelectorAll<HTMLElement>('[role="menuitem"]'),
    );
    expect(document.activeElement).toBe(rows[0]);

    await act(async () => {
      rows[0].dispatchEvent(
        new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }),
      );
    });
    expect(document.activeElement).toBe(rows[1]);

    await act(async () => {
      document.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
      );
    });
    expect(container.querySelector('[role="menu"]')).toBeNull();
    expect(document.activeElement).toBe(tile);
  });
});
