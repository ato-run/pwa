// @vitest-environment jsdom
//
// The folder explorer on a phone: one column, the roots first, a tap pushes the
// next level and Back returns, a long press opens the same menu as a bottom
// sheet, and a tap on a Resource opens it. fetch is a stub; nothing leaves the
// test.
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  appsRequests,
  backButton,
  click,
  dialog,
  flush,
  menuItems,
  phoneRowNamed,
  pressPointer,
  render,
  requests,
  rootRowNamed,
  rowNamed,
  serveApi,
  setViewport,
  text,
  unmount,
  wait,
  waitFor,
} from "./testSupport";

const appsFor = (defaultInstanceId: string | null): Record<string, unknown> => ({
  dres_notes: {
    default_instance_id: defaultInstanceId,
    candidates: [
      { instance_id: "cinst_board", display_name: "Task Board", connected: true },
    ],
  },
});

beforeEach(() => {
  requests.length = 0;
  setViewport(true);
});

afterEach(async () => {
  await unmount();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  document.body.innerHTML = "";
});

const title = () =>
  document.querySelector(".data-explorer-phone-title")?.textContent ?? "";

/** A scroll of the list, dispatched inside act so the Explorer may re-render. */
async function actScroll(): Promise<void> {
  await act(async () => {
    window.dispatchEvent(new Event("scroll"));
  });
  await flush();
}

describe("the Explorer on a phone", () => {
  it("draws one column of roots instead of the desktop tree", async () => {
    serveApi();
    await render();
    await waitFor(() => rootRowNamed("Your data") !== null);
    expect(document.querySelector(".data-explorer-tree")).toBeNull();
    expect(document.querySelector(".data-explorer-body")).toBeNull();
    expect(document.querySelector(".data-explorer-topbar")).toBeNull();
    expect(title()).toBe("Data");
    expect(
      [...document.querySelectorAll(".data-explorer-root-name")].map(
        (element) => element.textContent,
      ),
    ).toEqual(["Your data", "Acme", "Shared data"]);
  });

  it("taps into two levels and Back returns to each one", async () => {
    serveApi();
    await render();
    await waitFor(() => rootRowNamed("Your data") !== null);

    await click(rootRowNamed("Your data"));
    await waitFor(() => phoneRowNamed("Work") !== null);
    expect(title()).toBe("Your data");

    await click(phoneRowNamed("Work"));
    await waitFor(() => phoneRowNamed("Budget") !== null);
    expect(title()).toBe("Work");
    expect(text()).toContain("Work");

    await click(backButton());
    await waitFor(() => phoneRowNamed("Notes") !== null);
    expect(title()).toBe("Your data");

    await click(backButton());
    await waitFor(() => rootRowNamed("Your data") !== null);
    expect(title()).toBe("Data");
  });

  it("opens the row menu as a sheet on a long press, without opening the row", async () => {
    const opened: string[] = [];
    serveApi({ apps: appsFor("cinst_board") });
    await render({ onOpenApp: (id) => opened.push(id) });
    await waitFor(() => rootRowNamed("Your data") !== null);
    await click(rootRowNamed("Your data"));
    await waitFor(() => phoneRowNamed("Notes") !== null);
    const row = phoneRowNamed("Notes")!;

    await pressPointer(row, "pointerdown");
    await waitFor(() => menuItems().length > 0);
    expect(document.querySelector(".data-explorer-sheet")).not.toBeNull();
    expect(menuItems()).toContain("Properties");

    await pressPointer(row, "pointerup");
    await click(row);
    await wait(50);
    expect(opened).toEqual([]);
    expect(appsRequests()).toEqual([]);
    expect(dialog()).toBeNull();

    // Lifting the finger sends a compatibility mousedown and a click onto the
    // backdrop and items now under it: they belong to the long press, so the
    // sheet stays and nothing is chosen. A new tap on the backdrop closes it.
    const backdrop = document.querySelector<HTMLElement>(".data-explorer-sheet-backdrop")!;
    const firstItem = document.querySelector<HTMLElement>('.data-explorer-sheet [role="menuitem"]')!;
    await act(async () => {
      backdrop.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
      backdrop.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
      backdrop.click();
      firstItem.click();
    });
    expect(document.querySelector(".data-explorer-sheet")).not.toBeNull();
    expect(opened).toEqual([]);
    expect(appsRequests()).toEqual([]);
    await pressPointer(backdrop, "pointerdown");
    await click(backdrop);
    await waitFor(() => document.querySelector(".data-explorer-sheet") === null);
  });

  it("cancels a long press when the list scrolls", async () => {
    serveApi({ apps: { dres_notes: { default_instance_id: "cinst_board", candidates: [] } } });
    await render({ onOpenApp: () => undefined });
    await waitFor(() => rootRowNamed("Your data") !== null);
    await click(rootRowNamed("Your data"));
    await waitFor(() => phoneRowNamed("Notes") !== null);
    const row = phoneRowNamed("Notes")!;
    await pressPointer(row, "pointerdown", { x: 10, y: 10 });
    await waitFor(() => true);
    await actScroll();
    await wait(620);
    expect(menuItems()).toEqual([]);
  });

  it("cancels a long press when the finger moves", async () => {
    serveApi({ apps: appsFor("cinst_board") });
    await render({ onOpenApp: () => undefined });
    await waitFor(() => rootRowNamed("Your data") !== null);
    await click(rootRowNamed("Your data"));
    await waitFor(() => phoneRowNamed("Notes") !== null);
    const row = phoneRowNamed("Notes")!;
    await pressPointer(row, "pointerdown", { x: 10, y: 10 });
    await pressPointer(row, "pointermove", { x: 40, y: 40 });
    await wait(620);
    expect(menuItems()).toEqual([]);
  });

  it("opens a Resource with a tap", async () => {
    const opened: string[] = [];
    serveApi({ apps: appsFor("cinst_board") });
    await render({ onOpenApp: (id) => opened.push(id) });
    await waitFor(() => rootRowNamed("Your data") !== null);
    await click(rootRowNamed("Your data"));
    await waitFor(() => phoneRowNamed("Notes") !== null);
    await click(phoneRowNamed("Notes"));
    await waitFor(() => opened.length === 1);
    expect(opened).toEqual(["cinst_board"]);
    expect(dialog()).toBeNull();
  });
});

void rowNamed;
