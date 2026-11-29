// @vitest-environment jsdom
//
// The mobile Dock and its switch sheet: the first three pinned tabs plus
// 「すべて」, the modal that lists every other tab and app, the modal contract
// (label, focus trap, Escape / close / backdrop, focus back to 「すべて」) and
// the row menu that keeps pin/unpin and reordering available without a drag.
// The Dock is driven by the real model operations, so a press goes through the
// same state changes the workspace uses on a phone.
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useState } from "react";
import {
  closeTab,
  initialWorkspaceState,
  moveTab,
  openApp,
  pinTab,
  reAddPreset,
  selectTab,
  unpinTab,
  type WorkspaceState,
} from "./model";
import WorkspaceDock, {
  type WorkspaceDockLibraryApp,
} from "./WorkspaceDock";
import type { WorkspaceTabApp } from "./WorkspaceTabIcon";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const APPS: Record<string, WorkspaceTabApp> = {
  cinst_1: {
    label: "2048",
    color: null,
    glyph: null,
    imagePath: null,
    listingIconUrl: null,
  },
  cinst_2: {
    label: "Sokoban",
    color: null,
    glyph: null,
    imagePath: null,
    listingIconUrl: null,
  },
};

const LIBRARY_APPS: WorkspaceDockLibraryApp[] = [
  {
    instanceId: "cinst_notes",
    label: "Notes",
    color: null,
    glyph: null,
    imagePath: null,
    listingIconUrl: null,
  },
  {
    instanceId: "cinst_board",
    label: "Task Board",
    color: null,
    glyph: null,
    imagePath: null,
    listingIconUrl: null,
  },
];

function Harness({
  initial,
  libraryApps = LIBRARY_APPS,
}: {
  initial: WorkspaceState;
  libraryApps?: ReadonlyArray<WorkspaceDockLibraryApp>;
}) {
  const [state, setState] = useState(initial);
  return (
    <WorkspaceDock
      state={state}
      appFor={(tab) => APPS[tab.key] ?? null}
      libraryApps={libraryApps}
      onSelect={(tab) => setState((current) => selectTab(current, tab.key))}
      onClose={(tab) => setState((current) => closeTab(current, tab.key))}
      onPin={(tab) => setState((current) => pinTab(current, tab.key))}
      onUnpin={(tab) => setState((current) => unpinTab(current, tab.key))}
      onMove={(tab, toIndex) =>
        setState((current) => moveTab(current, tab.key, toIndex))
      }
      onOpenApp={(instanceId) =>
        setState((current) => openApp(current, instanceId))
      }
      onReAddPreset={(key) => setState((current) => reAddPreset(current, key))}
    />
  );
}

let container: HTMLDivElement;
let root: Root | null = null;

async function render(
  initial: WorkspaceState = initialWorkspaceState(),
  libraryApps: ReadonlyArray<WorkspaceDockLibraryApp> = LIBRARY_APPS,
): Promise<void> {
  container = document.createElement("div");
  container.id = "root";
  document.body.appendChild(container);
  await act(async () => {
    root = createRoot(container);
    root.render(<Harness initial={initial} libraryApps={libraryApps} />);
  });
}

const dock = () => container.querySelector<HTMLElement>("[data-workspace-dock]")!;
const dockButtons = () => [
  ...container.querySelectorAll<HTMLButtonElement>("[data-workspace-dock] button"),
];
const dockLabels = () =>
  dockButtons().map(
    (button) => button.querySelector(".workspace-dock-label")?.textContent,
  );
const dockNamed = (label: string) =>
  dockButtons().find(
    (button) =>
      button.querySelector(".workspace-dock-label")?.textContent === label,
  )!;
const allButton = () =>
  container.querySelector<HTMLButtonElement>("[data-workspace-dock-all]")!;
const dialog = () =>
  document.querySelector<HTMLElement>("[data-workspace-sheet]");
const backdrop = () =>
  document.querySelector<HTMLElement>(".workspace-sheet-backdrop")!;
const sheetButtons = () => [
  ...(dialog()?.querySelectorAll<HTMLButtonElement>("button") ?? []),
];
const sheetNamed = (name: string) =>
  sheetButtons().find(
    (button) =>
      button.getAttribute("aria-label") === name ||
      button.textContent?.trim() === name,
  )!;
const sheetRow = (key: string) =>
  dialog()!.querySelector<HTMLElement>(
    `[data-workspace-sheet-tab="${key}"]`,
  )!;

async function click(element: HTMLElement): Promise<void> {
  await act(async () => {
    element.click();
  });
}

async function press(
  element: HTMLElement,
  key: string,
  options: KeyboardEventInit = {},
): Promise<void> {
  element.focus();
  await act(async () => {
    element.dispatchEvent(
      new KeyboardEvent("keydown", {
        key,
        bubbles: true,
        cancelable: true,
        ...options,
      }),
    );
  });
}

const groupTitles = () =>
  [...(dialog()?.querySelectorAll(".workspace-sheet-group-title") ?? [])].map(
    (title) => title.textContent,
  );

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  act(() => root?.unmount());
  root = null;
  container?.remove();
  document.body.innerHTML = "";
});

describe("workspace dock — the first pinned tabs", () => {
  it("is a navigation of the first three pinned tabs plus All", async () => {
    await render();
    expect(dock()).toBeTruthy();
    expect(dock().tagName).toBe("NAV");
    expect(dock().getAttribute("aria-label")).toBe("Workspace tabs");
    expect(dockLabels()).toEqual([
      "Library",
      "Data",
      "Ato Mail",
      "All",
    ]);
    // The Dock is a navigation, not a tablist: the phone shows one screen.
    expect(container.querySelectorAll('[role="tab"]')).toHaveLength(0);
    expect(container.querySelector(".workspace-rail")).toBeNull();
  });

  it("marks only the selected tab, as currently-open navigation", async () => {
    await render();
    const current = dockButtons().filter(
      (button) => button.hasAttribute("aria-current"),
    );
    expect(current).toHaveLength(1);
    expect(current[0]).toBe(dockNamed("Library"));
    expect(current[0].getAttribute("aria-current")).toBe("page");
    expect(dockLabels().at(-1)).toBe("All");
    // The labels are drawn under the icons, not only announced.
    expect(dockNamed("Library").querySelector(".workspace-dock-label")).toBeTruthy();
    expect(dockNamed("Library").querySelector(".workspace-dock-icon")).toBeTruthy();
  });

  it("follows the person's pinned order; the rest stays one tap away", async () => {
    // Data Explorer moved to the front, Settings and the app are not in the Dock.
    const reordered = moveTab(initialWorkspaceState(), "data", 0);
    await render(openApp(reordered, "cinst_1"));
    expect(dockLabels()).toEqual([
      "Data",
      "Library",
      "Ato Mail",
      "All",
    ]);
  });

  it("selects a tab from the Dock", async () => {
    await render();
    await click(dockNamed("Data"));
    expect(dockNamed("Data").getAttribute("aria-current")).toBe("page");
    expect(dockNamed("Library").hasAttribute("aria-current")).toBe(false);
    await click(dockNamed("Library"));
    expect(dockNamed("Library").getAttribute("aria-current")).toBe("page");
  });
});

describe("workspace switch sheet — the modal contract", () => {
  it("opens from All as a labelled, modal dialog", async () => {
    await render(openApp(initialWorkspaceState(), "cinst_1"));
    expect(allButton().getAttribute("aria-haspopup")).toBe("dialog");
    expect(allButton().getAttribute("aria-expanded")).toBe("false");
    await click(allButton());
    const sheet = dialog()!;
    expect(sheet).toBeTruthy();
    expect(sheet.getAttribute("role")).toBe("dialog");
    expect(sheet.getAttribute("aria-modal")).toBe("true");
    const labelledBy = sheet.getAttribute("aria-labelledby");
    expect(labelledBy).toBeTruthy();
    expect(document.getElementById(labelledBy!)?.textContent).toBe("Apps");
    expect(allButton().getAttribute("aria-expanded")).toBe("true");
    // The dialog takes the focus when it opens.
    expect(document.activeElement).toBe(sheet);
    // The shell behind it is inert, so Tab cannot leave the sheet.
    expect(container.hasAttribute("inert")).toBe(true);
    expect(document.body.style.overflow).toBe("hidden");
  });

  it("lists the open tabs first, the selected one checked, close for apps", async () => {
    await render(openApp(initialWorkspaceState(), "cinst_1"));
    await click(allButton());
    expect(groupTitles()).toEqual(["Open apps", "Other apps"]);
    const row = sheetRow("cinst_1");
    expect(row).toBeTruthy();
    expect(row.textContent).toContain("2048");
    expect(row.querySelector(".workspace-sheet-switch")!.getAttribute("aria-current")).toBe("page");
    expect(row.querySelector(".workspace-sheet-check")).toBeTruthy();
    expect(sheetNamed("Close 2048")).toBeTruthy();
  });

  it("lists the pinned builtins outside the Dock and the other Library apps", async () => {
    await render(selectTab(initialWorkspaceState(), "settings"));
    await click(allButton());
    // Settings is pinned but the Dock only has room for the first three.
    expect(sheetRow("settings")).toBeTruthy();
    expect(sheetRow("settings")!.textContent).toContain("Settings");
    // A selected tab is checked wherever its row lives, not only in the open
    // apps list.
    expect(
      sheetRow("settings")
        .querySelector(".workspace-sheet-switch")!
        .getAttribute("aria-current"),
    ).toBe("page");
    expect(sheetRow("settings").querySelector(".workspace-sheet-check")).toBeTruthy();
    // The Dock tabs are not repeated in the sheet.
    for (const key of ["library", "data", "mail"]) {
      expect(sheetRow(key)).toBeNull();
    }
    // The Library apps that have no tab are one tap away.
    const libraryApp = dialog()!.querySelector(
      '[data-workspace-sheet-app="cinst_notes"]',
    );
    expect(libraryApp).toBeTruthy();
    expect(libraryApp!.textContent).toContain("Notes");
    expect(libraryApp!.querySelector('[aria-current="page"]')).toBeNull();
  });

  it("closes with Escape, the close button and the backdrop, and returns focus to All", async () => {
    await render();
    for (const close of [
      async () => press(dialog()!, "Escape"),
      async () => click(sheetNamed("Close")),
      async () => click(backdrop()),
    ]) {
      await click(allButton());
      expect(dialog()).toBeTruthy();
      await close();
      expect(dialog()).toBeNull();
      expect(document.activeElement).toBe(allButton());
      expect(container.hasAttribute("inert")).toBe(false);
      expect(document.body.style.overflow).toBe("");
    }
  });

  it("traps Tab inside the sheet", async () => {
    await render(openApp(initialWorkspaceState(), "cinst_1"));
    await click(allButton());
    const focusable = [
      ...dialog()!.querySelectorAll<HTMLElement>(
        'button:not([disabled]), a[href], input:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
      ),
    ];
    const first = focusable[0];
    const last = focusable.at(-1)!;
    await press(last, "Tab");
    expect(document.activeElement).toBe(first);
    await press(first, "Tab", { shiftKey: true });
    expect(document.activeElement).toBe(last);
  });

  it("gives every control an accessible name", async () => {
    await render(openApp(initialWorkspaceState(), "cinst_1"));
    await click(allButton());
    for (const button of sheetButtons()) {
      const named =
        button.getAttribute("aria-label")?.trim() ||
        button.textContent?.trim() ||
        "";
      expect(named, button.outerHTML).not.toBe("");
    }
  });

  it("closes an app tab from the sheet and keeps the sheet open", async () => {
    let state = openApp(initialWorkspaceState(), "cinst_1");
    state = openApp(state, "cinst_2");
    await render(state);
    await click(allButton());
    await click(sheetNamed("Close 2048"));
    expect(sheetRow("cinst_1")).toBeNull();
    // The other open tab is still there, and still selected.
    expect(sheetRow("cinst_2")).toBeTruthy();
    expect(sheetRow("cinst_2").querySelector(".workspace-sheet-switch")!.getAttribute("aria-current")).toBe("page");
    // Closing the selected app always returns to the Library, the dashboard.
    await click(sheetNamed("Close Sokoban"));
    expect(sheetRow("cinst_2")).toBeNull();
    expect(dockNamed("Library").getAttribute("aria-current")).toBe("page");
  });
});

describe("workspace switch sheet — opening and arranging", () => {
  it("opens one of the other Library apps as a tab", async () => {
    await render();
    await click(allButton());
    const libraryApp = dialog()!.querySelector<HTMLElement>(
      '[data-workspace-sheet-app="cinst_notes"]',
    )!;
    await click(
      libraryApp.querySelector<HTMLButtonElement>(".workspace-sheet-switch")!,
    );
    expect(dialog()).toBeNull();
    // The new tab is selected, so opening the sheet again checks it.
    await click(allButton());
    expect(sheetRow("cinst_notes")).toBeTruthy();
    expect(
      sheetRow("cinst_notes")
        .querySelector(".workspace-sheet-switch")!
        .getAttribute("aria-current"),
    ).toBe("page");
    expect(dockLabels()).toEqual(["Library", "Data", "Ato Mail", "All"]);
  });

  it("restores a preset that was closed from the other apps", async () => {
    let state = openApp(initialWorkspaceState(), "cinst_1");
    state = { ...state, selected: "library" };
    state = closeTab(state, "mail");
    await render(state);
    expect(dockLabels()).toEqual(["Library", "Data", "Settings", "All"]);
    await click(allButton());
    const preset = dialog()!.querySelector<HTMLElement>(
      '[data-workspace-sheet-preset="mail"]',
    )!;
    expect(preset.textContent).toContain("Ato Mail");
    await click(preset.querySelector<HTMLButtonElement>(".workspace-sheet-switch")!);
    expect(dialog()).toBeNull();
    // A restored preset rejoins the pinned group at its end (the rail's add
    // menu does the same); it is in the sheet rather than the Dock until the
    // person moves it forward.
    expect(dockLabels()).toEqual(["Library", "Data", "Settings", "All"]);
    await click(allButton());
    expect(sheetRow("mail")).toBeTruthy();
    expect(sheetRow("mail")!.textContent).toContain("Ato Mail");
  });

  it("pins and unpins from a row menu", async () => {
    const pinned = pinTab(openApp(initialWorkspaceState(), "cinst_1"), "cinst_1");
    await render(pinned);
    await click(allButton());
    // A pinned app outside the Dock sits in the other apps.
    expect(sheetRow("cinst_1")).toBeTruthy();
    await click(sheetNamed("More actions for 2048"));
    await click(sheetNamed("Unpin 2048"));
    // It moved to the open group, so it is in the first section now.
    expect(groupTitles()[0]).toBe("Open apps");
    expect(sheetRow("cinst_1")).toBeTruthy();
    await click(sheetNamed("More actions for 2048"));
    await click(sheetNamed("Pin 2048"));
    expect(groupTitles()).toEqual(["Other apps"]);
  });

  it("reorders from a row menu and the Dock follows", async () => {
    const pinned = pinTab(openApp(initialWorkspaceState(), "cinst_1"), "cinst_1");
    await render(pinned);
    await click(allButton());
    expect(dockLabels().slice(0, 3)).toEqual(["Library", "Data", "Ato Mail"]);
    await click(sheetNamed("More actions for Settings"));
    await click(sheetNamed("Move left"));
    expect(dockLabels().slice(0, 3)).toEqual(["Library", "Data", "Settings"]);
  });

  it("offers the browser open from an app row's menu, as a menu item", async () => {
    await render(openApp(initialWorkspaceState(), "cinst_1"));
    await click(allButton());
    await click(sheetNamed("More actions for 2048"));

    const item = sheetRow("cinst_1").querySelector<HTMLButtonElement>(
      'form.workspace-browser-open button[role="menuitem"]',
    )!;
    expect(item).toBeTruthy();
    expect(item.textContent?.trim()).toBe("Open in browser");
    const form = item.closest("form")!;
    expect(form.getAttribute("action")).toBe("/v1/selfhost/surfaces/cinst_1/open");
    expect(form.getAttribute("target")).toBe("_blank");

    // Pressing the item submits that form into a new tab and folds the menu
    // away. jsdom does not run a real form submission, so the form's submit
    // event stands in for the press. A browser drops a submission whose form
    // left the document while its submit event ran (checked on a real Chromium,
    // 2026-11-23), so the form must still be there once the event and its
    // microtasks are over; the menu folds a task later.
    await act(async () => {
      form.dispatchEvent(
        new Event("submit", { bubbles: true, cancelable: true }),
      );
      await Promise.resolve();
    });
    expect(form.isConnected).toBe(true);
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(dialog()).toBeTruthy();
    expect(dialog()!.querySelector('[role="menu"]')).toBeNull();
    expect(sheetRow("cinst_1")).toBeTruthy();
  });

  it("drops a row menu below a row in the upper half, so the header never covers it", async () => {
    // jsdom has no layout: the list is 400px tall from y=100, and the row's
    // own top is what the test moves.
    let rowTop = 110;
    const rect = (top: number, height: number) =>
      ({ top, height, bottom: top + height, left: 0, right: 390, width: 390, x: 0, y: top, toJSON: () => ({}) }) as DOMRect;
    const spy = vi
      .spyOn(Element.prototype, "getBoundingClientRect")
      .mockImplementation(function (this: Element) {
        return this.classList.contains("workspace-sheet-groups")
          ? rect(100, 400)
          : rect(rowTop, 34);
      });
    try {
      await render(openApp(initialWorkspaceState(), "cinst_1"));
      await click(allButton());
      await click(sheetNamed("More actions for 2048"));
      expect(
        dialog()!.querySelector('[role="menu"]')!.classList.contains(
          "workspace-sheet-menu-list--below",
        ),
      ).toBe(true);
      await click(sheetNamed("More actions for 2048"));
      rowTop = 420;
      await click(sheetNamed("More actions for 2048"));
      expect(
        dialog()!.querySelector('[role="menu"]')!.classList.contains(
          "workspace-sheet-menu-list--below",
        ),
      ).toBe(false);
    } finally {
      spy.mockRestore();
    }
  });

  it("closes an open row menu with Escape before the sheet itself", async () => {
    await render();
    await click(allButton());
    await click(sheetNamed("More actions for Settings"));
    expect(dialog()!.querySelector('[role="menu"]')).toBeTruthy();
    await press(dialog()!, "Escape");
    expect(dialog()).toBeTruthy();
    expect(dialog()!.querySelector('[role="menu"]')).toBeNull();
  });
});
