// @vitest-environment jsdom
//
// Opening a Resource: the person's default app opens its existing workspace
// tab, the chooser appears when there is no default yet, "always open with
// this app" writes the default before opening, and no candidate sends the
// person to the Library. fetch is a stub; nothing leaves the test.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  bodyOf,
  buttonNamed,
  click,
  dialog,
  menuItems,
  methodOf,
  render,
  requests,
  resourceFixture,
  rightClick,
  openMore,
  rowNamed,
  serveApi,
  setViewport,
  text,
  unmount,
  waitFor,
  writes,
} from "./testSupport";

/** The candidate row for one app in the chooser (its badge has its own text). */
const candidateButton = (name: string) =>
  [
    ...(dialog()?.querySelectorAll<HTMLButtonElement>(".data-explorer-candidate") ??
      []),
  ].find(
    (element) =>
      element.querySelector(".data-explorer-candidate-name")?.textContent === name,
  ) ?? null;

const candidate = (
  instance_id: string,
  display_name: string,
  overrides: Record<string, unknown> = {},
) => ({
  instance_id,
  display_name,
  connected: false,
  can_use: true,
  ...overrides,
});

const appsFor = (
  options: {
    default_instance_id?: string | null;
    candidates?: unknown[];
  } = {},
): Record<string, unknown> => ({
  dres_notes: {
    default_instance_id: options.default_instance_id ?? null,
    candidates: options.candidates ?? [
      candidate("cinst_board", "Task Board", { connected: true }),
      candidate("cinst_view", "Viewer"),
    ],
  },
});

beforeEach(() => {
  requests.length = 0;
  setViewport(false);
});

afterEach(async () => {
  await unmount();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  document.body.innerHTML = "";
});

describe("opening a Resource", () => {
  it("opens the default app's workspace tab at once, with no dialog", async () => {
    const opened: string[] = [];
    serveApi({ apps: appsFor({ default_instance_id: "cinst_board" }) });
    await render({ onOpenApp: (id) => opened.push(id) });
    await waitFor(() => rowNamed("Notes") !== null);
    await click(rowNamed("Notes"));
    await waitFor(() => opened.length === 1);
    expect(opened).toEqual(["cinst_board"]);
    expect(dialog()).toBeNull();
    expect(writes()).toEqual([]);
  });

  it("asks which app when there is no default, and can remember the answer", async () => {
    const opened: string[] = [];
    const order: string[] = [];
    serveApi({
      apps: appsFor(),
      onDefaultApp: () => {
        order.push("default");
        return { ok: true, status: 200, json: async () => ({}) };
      },
    });
    await render({
      onOpenApp: (id) => {
        order.push("open");
        opened.push(id);
      },
    });
    await waitFor(() => rowNamed("Notes") !== null);
    await click(rowNamed("Notes"));
    await waitFor(() => dialog() !== null);
    expect(text()).toContain("Task Board");
    expect(text()).toContain("Viewer");
    expect(text()).toContain("Connected");

    const always = dialog()!.querySelector<HTMLInputElement>(
      'input[type="checkbox"]',
    )!;
    await click(always);
    expect(always.checked).toBe(true);

    await click(candidateButton("Task Board"));
    await waitFor(() => opened.length === 1);
    expect(opened).toEqual(["cinst_board"]);
    const put = writes().find(
      (entry) =>
        methodOf(entry) === "PUT" &&
        entry.url.pathname === "/v1/data-explorer/resources/dres_notes/default-app",
    )!;
    expect(bodyOf(put)).toEqual({ instance_id: "cinst_board" });
    expect(order).toEqual(["default", "open"]);
    expect(dialog()).toBeNull();
  });

  it("opens the chosen app directly when the box is not checked", async () => {
    const opened: string[] = [];
    serveApi({ apps: appsFor() });
    await render({ onOpenApp: (id) => opened.push(id) });
    await waitFor(() => rowNamed("Notes") !== null);
    await click(rowNamed("Notes"));
    await waitFor(() => dialog() !== null);
    await click(candidateButton("Viewer"));
    await waitFor(() => opened.length === 1);
    expect(opened).toEqual(["cinst_view"]);
    expect(writes()).toEqual([]);
  });

  it("says when no app can open it and offers the Library", async () => {
    let library = 0;
    serveApi({ apps: appsFor({ candidates: [] }) });
    await render({ onOpenLibrary: () => { library += 1; } });
    await waitFor(() => rowNamed("Notes") !== null);
    await click(rowNamed("Notes"));
    await waitFor(() => dialog() !== null);
    expect(text()).toContain("No apps can open this data.");
    await click(buttonNamed("Open the library", dialog()!));
    await waitFor(() => library === 1);
    expect(dialog()).toBeNull();
  });

  it("always shows the chooser for ほかのアプリで開く, marking the current default", async () => {
    const opened: string[] = [];
    serveApi({ apps: appsFor({ default_instance_id: "cinst_board" }) });
    await render({ onOpenApp: (id) => opened.push(id) });
    await waitFor(() => rowNamed("Notes") !== null);
    await rightClick(rowNamed("Notes")!);
    await waitFor(() => menuItems().includes("Open in another app"));
    await click(buttonNamed("Open in another app"));
    await waitFor(() => dialog() !== null);
    expect(dialog()!.textContent).toContain("Default");
    await click(candidateButton("Viewer"));
    await waitFor(() => opened.length === 1);
    expect(opened).toEqual(["cinst_view"]);
  });

  it("clears the default app from the chooser", async () => {
    serveApi({
      apps: appsFor({ default_instance_id: "cinst_board" }),
      onDefaultApp: () => ({ ok: true, status: 200, json: async () => ({}) }),
    });
    await render({});
    await waitFor(() => rowNamed("Notes") !== null);
    await rightClick(rowNamed("Notes")!);
    await waitFor(() => menuItems().includes("Open in another app"));
    await click(buttonNamed("Open in another app"));
    await waitFor(() => dialog() !== null);
    await click(buttonNamed("Clear default app", dialog()!));
    await waitFor(() => writes().length === 1);
    const put = writes()[0];
    expect(put.url.pathname).toBe(
      "/v1/data-explorer/resources/dres_notes/default-app",
    );
    expect(bodyOf(put)).toEqual({ instance_id: null });
  });

  it("opens from the Open menu item as a row click does", async () => {
    const opened: string[] = [];
    serveApi({ apps: appsFor({ default_instance_id: "cinst_board" }) });
    await render({ onOpenApp: (id) => opened.push(id) });
    await waitFor(() => rowNamed("Notes") !== null);
    await openMore(rowNamed("Notes")!);
    await click(buttonNamed("Open"));
    await waitFor(() => opened.length === 1);
    expect(opened).toEqual(["cinst_board"]);
  });
});

void resourceFixture;
