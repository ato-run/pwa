// @vitest-environment jsdom
//
// The workspace rail: the standard vertical tab pattern with the
// installation's two groups, a remembered expand toggle, close/pin controls and
// a keyboard form of the drag. A mouse pointer resting on the collapsed rail
// previews the expanded layout without pinning it open, and a row's actions
// exist in the DOM on every row (the stylesheet decides which are visible).
// The rail is rendered with the real model operations, so a key press goes
// through the same state changes the app uses.
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { useState } from "react";
import {
  closeTab,
  initialWorkspaceState,
  moveTab,
  openApp,
  pinTab,
  reAddPreset,
  selectTab,
  setRailExpanded,
  unpinTab,
  type WorkspaceState,
} from "./model";
import WorkspaceRail from "./WorkspaceRail";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const APP_LABELS: Record<string, string> = {
  cinst_1: "Task Board",
  cinst_2: "Sokoban",
};

function Harness({ initial }: { initial: WorkspaceState }) {
  const [state, setState] = useState(initial);
  return (
    <WorkspaceRail
      state={state}
      appFor={(tab) => {
        const label = APP_LABELS[tab.key];
        return label
          ? {
              label,
              color: null,
              glyph: null,
              imagePath: null,
              listingIconUrl: null,
            }
          : null;
      }}
      onSelect={(tab) => setState((current) => selectTab(current, tab.key))}
      onClose={(tab) => setState((current) => closeTab(current, tab.key))}
      onPin={(tab) => setState((current) => pinTab(current, tab.key))}
      onUnpin={(tab) => setState((current) => unpinTab(current, tab.key))}
      onMove={(tab, toIndex) =>
        setState((current) => moveTab(current, tab.key, toIndex))
      }
      onToggleExpanded={() =>
        setState((current) => setRailExpanded(current, !current.railExpanded))
      }
      onReAddPreset={(key) => setState((current) => reAddPreset(current, key))}
    />
  );
}

let container: HTMLDivElement;
let root: Root | null = null;

async function render(initial: WorkspaceState = initialWorkspaceState()): Promise<void> {
  container = document.createElement("div");
  document.body.appendChild(container);
  await act(async () => {
    root = createRoot(container);
    root.render(<Harness initial={initial} />);
  });
}

const tabs = () =>
  [...container.querySelectorAll<HTMLElement>('[role="tab"]')];
const tabLabels = () => tabs().map((tab) => tab.getAttribute("aria-label"));
const tabNamed = (name: string) =>
  tabs().find((tab) => tab.getAttribute("aria-label") === name)!;
const actions = (name: string) =>
  [...container.querySelectorAll<HTMLButtonElement>("button")].find(
    (button) => button.getAttribute("aria-label") === name,
  )!;
const rail = () => container.querySelector<HTMLElement>("nav.workspace-rail")!;
const row = (key: string) =>
  container.querySelector<HTMLElement>(`[data-workspace-tab-row="${key}"]`)!;
const tabNames = () =>
  [...container.querySelectorAll(".workspace-tab-name")].map(
    (node) => node.textContent,
  );

async function press(element: HTMLElement, key: string, options: KeyboardEventInit = {}): Promise<void> {
  element.focus();
  await act(async () => {
    element.dispatchEvent(
      new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...options }),
    );
  });
}

async function click(element: HTMLElement): Promise<void> {
  await act(async () => {
    element.click();
  });
}

/**
 * A pointer crossing the rail's boundary. React derives onPointerEnter/Leave
 * from pointerover/pointerout, which is also what a real browser sends when a
 * mouse enters or leaves the element.
 */
async function pointer(
  target: HTMLElement,
  type: "pointerover" | "pointerout",
  options: { pointerType?: string; relatedTarget?: EventTarget | null } = {},
): Promise<void> {
  await act(async () => {
    target.dispatchEvent(
      new PointerEvent(type, {
        bubbles: true,
        cancelable: true,
        pointerType: options.pointerType ?? "mouse",
        relatedTarget: options.relatedTarget ?? null,
      }),
    );
  });
}

async function wait(ms: number): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });
}

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  act(() => root?.unmount());
  root = null;
  container?.remove();
  document.body.innerHTML = "";
});

describe("workspace rail — the tab pattern", () => {
  it("is one vertical tablist with the four presets as tabs", async () => {
    await render();
    const list = container.querySelector('[role="tablist"]')!;
    expect(list).toBeTruthy();
    expect(list.getAttribute("aria-orientation")).toBe("vertical");
    expect(list.getAttribute("aria-label")).toBe("Workspace tabs");
    expect(tabLabels()).toEqual([
      "Library",
      "Data",
      "Ato Mail",
      "Settings",
    ]);
    // Selected = the only tab stop; the panel it names is the selected tab.
    expect(tabs().filter((tab) => tab.tabIndex === 0)).toHaveLength(1);
    expect(tabNamed("Library").getAttribute("aria-selected")).toBe("true");
    expect(tabNamed("Library").id).toBe("workspace-tab-library");
    expect(tabNamed("Data").getAttribute("aria-selected")).toBe("false");
  });

  it("keeps the accessible name when the rail is icon-only", async () => {
    await render();
    expect(container.querySelector(".workspace-tab-name")).toBeNull();
    expect(tabLabels()).toEqual([
      "Library",
      "Data",
      "Ato Mail",
      "Settings",
    ]);
  });

  it("shows the names, and the two group headings, when expanded", async () => {
    await render(setRailExpanded(initialWorkspaceState(), true));
    expect(
      [...container.querySelectorAll(".workspace-tab-name")].map(
        (node) => node.textContent,
      ),
    ).toEqual(["Library", "Data", "Ato Mail", "Settings"]);
    const headings = [...container.querySelectorAll(".workspace-rail-group-title")].map(
      (node) => node.textContent,
    );
    expect(headings).toEqual(["Pinned"]);
    // The open-apps group has no heading while nothing is open.
    expect(container.textContent).not.toContain("Open apps");
  });

  it("remembers the expanded flag through the toggle", async () => {
    await render();
    const toggle = actions("Show tab names");
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    await click(toggle);
    expect(actions("Hide tab names").getAttribute("aria-expanded")).toBe("true");
    expect(container.querySelectorAll(".workspace-tab-name")).toHaveLength(4);
  });

  it("draws the open group and its heading once an app is open", async () => {
    await render(setRailExpanded(openApp(initialWorkspaceState(), "cinst_1"), true));
    const headings = [...container.querySelectorAll(".workspace-rail-group-title")].map(
      (node) => node.textContent,
    );
    expect(headings).toEqual(["Pinned", "Open apps"]);
    expect(tabLabels()).toContain("Task Board");
    // The app starts in the open group, after the pinned presets.
    expect(tabLabels().at(-1)).toBe("Task Board");
  });
});

describe("workspace rail — the hover preview", () => {
  it("shows the names while a mouse rests on the collapsed rail, and hides them when it leaves", async () => {
    await render();
    expect(rail().classList.contains("workspace-rail--expanded")).toBe(false);
    expect(tabNames()).toEqual([]);

    await pointer(rail(), "pointerover");
    // The preview waits for the pointer to rest: no names yet.
    expect(tabNames()).toEqual([]);

    await wait(160);
    expect(rail().classList.contains("workspace-rail--peek")).toBe(true);
    expect(rail().classList.contains("workspace-rail--expanded")).toBe(true);
    expect(tabNames()).toEqual(["Library", "Data", "Ato Mail", "Settings"]);

    // Leaving withdraws it at once, without waiting for another delay.
    await pointer(rail(), "pointerout", { relatedTarget: document.body });
    expect(rail().classList.contains("workspace-rail--peek")).toBe(false);
    expect(rail().classList.contains("workspace-rail--expanded")).toBe(false);
    expect(tabNames()).toEqual([]);
  });

  it("cancels a pending preview when the pointer leaves before the delay", async () => {
    await render();
    await pointer(rail(), "pointerover");
    await pointer(rail(), "pointerout", { relatedTarget: document.body });
    await wait(200);
    expect(rail().classList.contains("workspace-rail--peek")).toBe(false);
    expect(tabNames()).toEqual([]);
  });

  it("does not preview for a touch pointer", async () => {
    await render();
    await pointer(rail(), "pointerover", { pointerType: "touch" });
    await wait(200);
    expect(rail().classList.contains("workspace-rail--peek")).toBe(false);
    expect(tabNames()).toEqual([]);
  });

  it("keeps the toggle's pinned state apart from the preview", async () => {
    await render();
    await click(actions("Show tab names"));
    expect(actions("Hide tab names").getAttribute("aria-expanded")).toBe("true");
    expect(rail().classList.contains("workspace-rail--expanded")).toBe(true);

    await pointer(rail(), "pointerover");
    await wait(200);
    await pointer(rail(), "pointerout", { relatedTarget: document.body });
    // The pin is the persistent setting: leaving the rail hides nothing.
    expect(actions("Hide tab names").getAttribute("aria-expanded")).toBe("true");
    expect(rail().classList.contains("workspace-rail--expanded")).toBe(true);
    expect(rail().classList.contains("workspace-rail--peek")).toBe(false);
    expect(container.querySelectorAll(".workspace-tab-name")).toHaveLength(4);
  });
});

describe("workspace rail — keyboard", () => {
  it("moves the focus with the arrow keys, wrapping at the ends", async () => {
    await render();
    await press(tabNamed("Library"), "ArrowDown");
    expect(document.activeElement).toBe(tabNamed("Data"));
    await press(tabNamed("Data"), "ArrowDown");
    expect(document.activeElement).toBe(tabNamed("Ato Mail"));
    await press(tabNamed("Ato Mail"), "ArrowUp");
    expect(document.activeElement).toBe(tabNamed("Data"));
    await press(tabNamed("Data"), "End");
    expect(document.activeElement).toBe(tabNamed("Settings"));
    await press(tabNamed("Settings"), "ArrowDown");
    expect(document.activeElement).toBe(tabNamed("Library"));
    await press(tabNamed("Library"), "Home");
    expect(document.activeElement).toBe(tabNamed("Library"));
  });

  it("selects the focused tab with Enter and Space", async () => {
    await render();
    await press(tabNamed("Data"), "Enter");
    expect(tabNamed("Data").getAttribute("aria-selected")).toBe("true");
    expect(tabNamed("Library").getAttribute("aria-selected")).toBe("false");
    await press(tabNamed("Settings"), " ");
    expect(tabNamed("Settings").getAttribute("aria-selected")).toBe("true");
  });

  it("closes an app tab with Delete, and a builtin never closes", async () => {
    await render(openApp(initialWorkspaceState(), "cinst_1"));
    expect(tabLabels()).toContain("Task Board");
    await press(tabNamed("Library"), "Delete");
    expect(tabLabels()).toContain("Library");
    await press(tabNamed("Task Board"), "Delete");
    expect(tabLabels()).not.toContain("Task Board");
  });

  it("reorders within the group with Alt+Arrow, the keyboard form of the drag", async () => {
    await render(initialWorkspaceState());
    await press(tabNamed("Library"), "ArrowDown", { altKey: true });
    expect(tabLabels()).toEqual([
      "Data",
      "Library",
      "Ato Mail",
      "Settings",
    ]);
    await press(tabNamed("Library"), "ArrowUp", { altKey: true });
    expect(tabLabels()).toEqual([
      "Library",
      "Data",
      "Ato Mail",
      "Settings",
    ]);
  });
});

describe("workspace rail — close and pin controls", () => {
  it("closes an app from its own control", async () => {
    await render(setRailExpanded(openApp(initialWorkspaceState(), "cinst_1"), true));
    await click(actions("Close Task Board"));
    expect(tabLabels()).not.toContain("Task Board");
  });

  it("pins an app and unpins a preset", async () => {
    await render(setRailExpanded(openApp(initialWorkspaceState(), "cinst_1"), true));
    await click(actions("Pin Task Board"));
    // The app joined the pinned group, so its control now offers unpinning and
    // there is no open group left to head.
    expect(actions("Unpin Task Board")).toBeTruthy();
    expect(container.textContent).not.toContain("Open apps");
    expect(container.querySelectorAll(".workspace-rail-group")).toHaveLength(1);

    await click(actions("Unpin Ato Mail"));
    expect(actions("Pin Ato Mail")).toBeTruthy();
  });

  it("puts a closed preset back from the rail's add menu", async () => {
    await render(setRailExpanded(closeTab(initialWorkspaceState(), "mail"), true));
    expect(tabLabels()).not.toContain("Ato Mail");
    await click(actions("Add a tab"));
    const item = [...container.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')].find(
      (button) => button.textContent === "Ato Mail",
    )!;
    expect(item).toBeTruthy();
    await click(item);
    expect(tabLabels()).toContain("Ato Mail");
    expect(actions("Add a tab")).toBeFalsy();
  });

  it("offers the browser open on the selected app row, and keeps every row's actions in the DOM", async () => {
    let state = openApp(initialWorkspaceState(), "cinst_1");
    state = openApp(state, "cinst_2");
    await render(setRailExpanded(state, true));

    // The actions exist on the unselected row too; only the stylesheet hides
    // them there, so a hidden control is never a tab stop by accident.
    expect(row("cinst_1").classList.contains("workspace-tab-row--selected")).toBe(false);
    expect(row("cinst_1").querySelector(".workspace-tab-actions")).toBeTruthy();
    expect(row("cinst_2").classList.contains("workspace-tab-row--selected")).toBe(true);
    expect(row("cinst_2").querySelector(".workspace-tab-actions")).toBeTruthy();

    const form = row("cinst_2").querySelector<HTMLFormElement>(
      "form.workspace-browser-open",
    )!;
    expect(form).toBeTruthy();
    expect(form.getAttribute("action")).toBe("/v1/selfhost/surfaces/cinst_2/open");
    expect(form.getAttribute("target")).toBe("_blank");
    const button = form.querySelector<HTMLButtonElement>("button")!;
    expect(button.getAttribute("aria-label")).toBe("Open Sokoban in browser");
    expect(button.className).toBe("workspace-tab-action");
  });
});
