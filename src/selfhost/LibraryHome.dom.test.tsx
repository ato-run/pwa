// @vitest-environment jsdom
//
// The self-hosted Library: the person's own apps as before, then one section
// per team Space — headed with the organization's name and holding the
// Instances the host shared through it. A host with no Spaces (or an older
// host whose Instance list carries no `space`) renders the core Library.
//
// It also owns things the hosted Library does not: it has no heading of its
// own, adding an app is the grid's last tile — carrying the ways the host
// enabled (`GET /v1/selfhost/info` → `library.add_sources`) — a tile has no
// visible ⋯ button, and opening an app is a same-origin form POST that opens a
// new tab instead of a link at the app's address.
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const listMock = vi.hoisted(() => vi.fn());
const spacesMock = vi.hoisted(() => vi.fn());
const infoMock = vi.hoisted(() => vi.fn());
vi.mock("@/components/personal-apps/computeClient", () => ({
  computeClient: {
    list: () => listMock(),
    presence: () => Promise.resolve({ instances: [] }),
    operators: () => Promise.resolve({ instances: [] }),
    removeApp: vi.fn(),
    readData: vi.fn(),
  },
  iconImageUrl: (path: string | null) => path,
}));
vi.mock("./spacesClient", () => ({
  listSelfhostSpaces: () => spacesMock(),
}));
vi.mock("./infoClient", () => ({
  loadLibraryAddSources: () => infoMock(),
}));

import { coreExtensions } from "@/app/extensions/core";
import { installExtensions } from "@/app/extensions/registry";
import { resetIconMemoryForTests } from "@/components/personal-apps/AppIcon";
import { resetMyAppsStoreForTests } from "@/components/personal-apps/myAppsStore";
import type { PersonalApp } from "@/components/personal-apps/types";
import LibraryHome from "./LibraryHome";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const acme = { organization_id: "org_acme", name: "Acme", slug: "acme" };

function app(overrides: Partial<PersonalApp> = {}): PersonalApp {
  return {
    instance_id: "cinst_own",
    compute_id: "cmp_own",
    schema_id: "csch_own",
    display_name: "2048",
    default_display_name: "2048",
    icon_color: null,
    icon_glyph: null,
    icon_image_path: null,
    listing_icon_url: null,
    role: "owner",
    origin_kind: "github_public",
    origin_key: null,
    host_slug: "cinst-own",
    app_url: "https://cinst-own.example.invalid/",
    status: "active",
    created_at: "2026-09-01T00:00:00.000Z",
    updated_at: "2026-09-02T00:00:00.000Z",
    ...overrides,
  };
}

const teamApp = app({
  instance_id: "cinst_team",
  compute_id: "cmp_team",
  display_name: "Team Notes",
  default_display_name: "Team Notes",
  host_slug: "cinst-team",
  app_url: "https://cinst-team.example.invalid/",
  role: "editor",
  space: acme,
});

let container: HTMLDivElement;
let root: Root | null = null;

async function flush(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
}

async function waitFor(check: () => boolean, timeoutMs = 3000): Promise<void> {
  const started = Date.now();
  while (!check()) {
    if (Date.now() - started > timeoutMs) {
      throw new Error("timed out waiting for the Library");
    }
    await flush();
  }
}

async function mount(
  onAdd: () => void = () => {},
  onNavigate: (route: string) => void = () => {},
): Promise<void> {
  container = document.createElement("div");
  document.body.appendChild(container);
  await act(async () => {
    root = createRoot(container);
    root.render(
      <LibraryHome
        view="split"
        signedIn
        authState="verified"
        userId="u1"
        onSignIn={() => {}}
        onAdd={onAdd}
        onNavigate={onNavigate}
        onOpenDetail={() => {}}
        onViewChange={() => {}}
      />,
    );
  });
  await flush();
}

const headings = () =>
  [...container.querySelectorAll("h2")].map((heading) => heading.textContent);

/** The person's own tile grid, as opposed to a Space section's. */
const ownGrid = () =>
  container.querySelector<HTMLElement>(".home-screen > .app-grid");

/** The add tile, wherever the host's ways currently stand. */
const addTile = () =>
  container.querySelector<HTMLElement>(".app-tile-add");

beforeEach(() => {
  localStorage.clear();
  resetMyAppsStoreForTests();
  resetIconMemoryForTests();
  vi.stubEnv("VITE_ATO_DISTRIBUTION", "selfhost");
  installExtensions(coreExtensions);
  listMock.mockReset();
  spacesMock.mockReset();
  infoMock.mockReset();
  infoMock.mockResolvedValue([{ kind: "import" }]);
});

afterEach(() => {
  act(() => root?.unmount());
  root = null;
  container?.remove();
  vi.unstubAllEnvs();
});

describe("self-hosted Library — team Spaces", () => {
  it("draws one section per Space, headed with the organization's name", async () => {
    listMock.mockResolvedValue({ instances: [app(), teamApp] });
    spacesMock.mockResolvedValue([{ ...acme, role: "member" }]);

    await mount();
    await waitFor(() => headings().includes("Acme"));

    const section = container.querySelector<HTMLElement>(".home-screen-section")!;
    expect(section).not.toBeNull();
    expect(section.querySelector(".app-tile-name")?.textContent).toBe("Team Notes");
    // Opening a Space's app is the Library's own open flow: the same control
    // as an own tile, which on this connection asks the host for an app
    // session rather than linking at the app's address.
    const openControl = section.querySelector<HTMLElement>(".app-tile-main");
    expect(openControl).toBeTruthy();
    expect(openControl?.tagName).not.toBe("A");
    // The Space's app is under its heading, not duplicated in the own grid.
    expect(ownGrid()?.textContent).toContain("2048");
    expect(ownGrid()?.textContent).not.toContain("Team Notes");
  });

  it("keeps an app the person owns in their own grid even when it is shared with a Space", async () => {
    const ownShared = app({ space: acme });
    listMock.mockResolvedValue({ instances: [ownShared, teamApp] });
    spacesMock.mockResolvedValue([{ ...acme, role: "admin" }]);

    await mount();
    await waitFor(() => headings().includes("Acme"));

    const section = container.querySelector<HTMLElement>(".home-screen-section")!;
    expect(section.textContent).toContain("Team Notes");
    expect(section.textContent).not.toContain("2048");
    expect(ownGrid()?.textContent).toContain("2048");
  });

  it("shows nothing new when the person has no Spaces", async () => {
    listMock.mockResolvedValue({ instances: [app(), teamApp] });
    spacesMock.mockResolvedValue([]);

    await mount();
    await waitFor(() => ownGrid() !== null);

    expect(container.querySelector(".home-screen-section")).toBeNull();
    expect(headings()).toEqual([]);
    // Nothing disappears either: an Instance with no Space to draw it under
    // stays in the person's own grid.
    expect(ownGrid()?.textContent).toContain("Team Notes");
  });

  it("treats a missing space field as no Space", async () => {
    // An older host sends no `space` on Instances, yet answers the Spaces
    // route: the Instance stays in the own grid and no empty section appears.
    listMock.mockResolvedValue({ instances: [app({ space: undefined })] });
    spacesMock.mockResolvedValue([{ ...acme, role: "member" }]);

    await mount();
    await waitFor(() => ownGrid() !== null);

    expect(container.querySelector(".home-screen-section")).toBeNull();
    expect(headings()).toEqual([]);
    expect(ownGrid()?.textContent).toContain("2048");
  });

  it("offers team settings beside a Space the viewer manages", async () => {
    const onNavigate = vi.fn();
    listMock.mockResolvedValue({ instances: [app(), teamApp] });
    spacesMock.mockResolvedValue([{ ...acme, role: "owner" }]);

    await mount(() => {}, onNavigate);
    await waitFor(() => headings().includes("Acme"));

    const section = container.querySelector<HTMLElement>(".home-screen-section")!;
    const manage = Array.from(section.querySelectorAll("button")).find(
      (element) => element.textContent?.trim() === "Team settings",
    );
    expect(manage).toBeTruthy();
    await act(async () => manage!.click());
    // The team's one place is Settings -> Teams, inside the settings layout.
    expect(onNavigate).toHaveBeenCalledWith("/settings/teams/org_acme");
  });

  it("offers no team settings to a plain member of a Space", async () => {
    listMock.mockResolvedValue({ instances: [app(), teamApp] });
    spacesMock.mockResolvedValue([{ ...acme, role: "member" }]);

    await mount();
    await waitFor(() => headings().includes("Acme"));

    const section = container.querySelector<HTMLElement>(".home-screen-section")!;
    expect(section.textContent).not.toContain("Team settings");
    expect(section.querySelector(".home-screen-section-manage")).toBeNull();
  });

  it("keeps the core Library when the host has no Spaces route", async () => {
    listMock.mockResolvedValue({ instances: [app()] });
    spacesMock.mockRejectedValue(new Error("selfhost_spaces_http_404"));

    await mount();
    await waitFor(() => ownGrid() !== null);

    expect(container.querySelector(".home-screen-section")).toBeNull();
    expect(ownGrid()?.textContent).toContain("2048");
  });
});

describe("self-hosted Library — adding an app", () => {
  it("draws no My Apps heading and no divider above the grid", async () => {
    listMock.mockResolvedValue({ instances: [app()] });
    spacesMock.mockResolvedValue([]);

    await mount();
    await waitFor(() => ownGrid() !== null);

    expect(container.querySelector(".pane-title")).toBeNull();
    expect(container.querySelector(".library-tabs-row")).toBeNull();
    expect(container.textContent).not.toContain("My Apps");
  });

  it("puts the add tile last in the person's own grid, with no side button", async () => {
    listMock.mockResolvedValue({ instances: [app()] });
    spacesMock.mockResolvedValue([]);

    await mount();
    await waitFor(() => addTile() !== null);

    const tiles = ownGrid()!.children;
    const last = tiles[tiles.length - 1] as HTMLElement;
    expect(last.querySelector(".app-tile-add")).toBe(addTile());
    expect(addTile()?.textContent).toContain("Add App");
    // Adding moved into the grid; the top-right button is gone on this host.
    expect(container.querySelector(".library-add-action")).toBeNull();

    // And it is the LAST one, after every app tile.
    const appTiles = ownGrid()!.querySelectorAll(".app-tile-main");
    expect(appTiles.length).toBe(1);
  });

  it("acts directly when the host enabled one way", async () => {
    const onAdd = vi.fn();
    listMock.mockResolvedValue({ instances: [app()] });
    spacesMock.mockResolvedValue([]);

    await mount(onAdd);
    await waitFor(() => addTile() !== null);

    await act(async () => addTile()!.click());
    expect(onAdd).toHaveBeenCalledOnce();
    expect(container.querySelector('[role="menu"]')).toBeNull();
  });

  it("offers the host's several ways from the tile", async () => {
    const onAdd = vi.fn();
    listMock.mockResolvedValue({ instances: [app()] });
    spacesMock.mockResolvedValue([]);
    infoMock.mockResolvedValue([
      { kind: "import" },
      { kind: "link", id: "discover", label: "ato.run Discover", url: "https://ato.run/discover" },
      { kind: "link", id: "hub", label: "Capsule Hub", url: "https://hub.example.invalid/" },
    ]);

    await mount(onAdd);
    await waitFor(() => addTile() !== null);

    await act(async () => addTile()!.click());
    const menu = container.querySelector('[role="menu"]')!;
    expect(menu).toBeTruthy();

    const links = Array.from(menu.querySelectorAll<HTMLAnchorElement>("a[role='menuitem']"));
    expect(links.map((link) => link.textContent?.trim())).toEqual([
      "ato.run Discover",
      "Capsule Hub",
    ]);
    for (const link of links) {
      expect(link.getAttribute("target")).toBe("_blank");
      expect(link.getAttribute("rel")).toBe("noopener noreferrer");
    }

    await act(async () => {
      (menu.querySelector("button[role='menuitem']") as HTMLElement).click();
    });
    expect(onAdd).toHaveBeenCalledOnce();
    expect(container.querySelector('[role="menu"]')).toBeNull();
  });

  it("keeps the installation's import while the host has not answered", async () => {
    const onAdd = vi.fn();
    listMock.mockResolvedValue({ instances: [app()] });
    spacesMock.mockResolvedValue([]);
    // A host that is slow, or that has no route at all, is not a reason to
    // lose the way in: the tile is already the installation's own import.
    infoMock.mockReturnValue(new Promise(() => {}));

    await mount(onAdd);
    await waitFor(() => addTile() !== null);

    await act(async () => addTile()!.click());
    expect(onAdd).toHaveBeenCalledOnce();
  });
});

describe("self-hosted Library — the app tile", () => {
  const menuRows = () =>
    Array.from(document.querySelectorAll(".ios-ctx-item"), (node) =>
      (node.textContent ?? "").trim(),
    );

  const openTileMenu = async () => {
    const source = ownGrid()?.querySelector<HTMLElement>(".ios-ctx-source");
    expect(source).toBeTruthy();
    await act(async () => {
      source!.dispatchEvent(
        new window.MouseEvent("contextmenu", { bubbles: true, cancelable: true }),
      );
    });
    await act(async () => {
      await Promise.resolve();
    });
  };

  it("draws no ⋯ button on a tile", async () => {
    listMock.mockResolvedValue({ instances: [app()] });
    spacesMock.mockResolvedValue([]);
    await mount();
    await waitFor(() => ownGrid() !== null);

    expect(ownGrid()?.querySelector(".app-tile-menu")).toBeNull();
    const actionButtons = Array.from(container.querySelectorAll("button")).filter(
      (button) => (button.getAttribute("aria-label") ?? "").startsWith("Actions for"),
    );
    expect(actionButtons).toEqual([]);
    // The app is still the whole tile.
    expect(ownGrid()?.textContent).toContain("2048");
  });

  it("keeps Open, App info and Remove on the tile's own menu", async () => {
    listMock.mockResolvedValue({ instances: [app()] });
    spacesMock.mockResolvedValue([]);
    await mount();
    await waitFor(() => ownGrid() !== null);

    expect(document.querySelector('[role="menu"]')).toBeNull();
    await openTileMenu();

    expect(document.querySelector('[role="menu"]')).toBeTruthy();
    const labels = menuRows();
    expect(labels.some((label) => label.startsWith("Open"))).toBe(true);
    expect(labels.some((label) => label.startsWith("App info"))).toBe(true);
    expect(labels.some((label) => label.startsWith("Remove App"))).toBe(true);
  });

  it("submits the tile's open form into a new tab", async () => {
    listMock.mockResolvedValue({ instances: [app()] });
    spacesMock.mockResolvedValue([]);
    await mount();
    await waitFor(() => ownGrid() !== null);

    const form = ownGrid()!.querySelector<HTMLFormElement>("form.app-open-form")!;
    expect(form).toBeTruthy();
    expect(form.getAttribute("action")).toBe("/v1/selfhost/surfaces/cinst_own/open");
    expect(form.getAttribute("target")).toBe("_blank");
    expect(form.getAttribute("rel")).toContain("noopener");
    expect(form.querySelector("button")?.getAttribute("type")).toBe("submit");
    // No anchor: this connection opens an app by POST, not by linking at it.
    expect(ownGrid()!.querySelector("a.app-tile-main")).toBeNull();
  });

  it("submits the context menu's open form into a new tab as well", async () => {
    listMock.mockResolvedValue({ instances: [app()] });
    spacesMock.mockResolvedValue([]);
    await mount();
    await waitFor(() => ownGrid() !== null);
    await openTileMenu();

    const form = document.querySelector<HTMLFormElement>(
      '[role="menu"] form.app-open-form',
    )!;
    expect(form).toBeTruthy();
    expect(form.getAttribute("action")).toBe("/v1/selfhost/surfaces/cinst_own/open");
    expect(form.getAttribute("target")).toBe("_blank");
    expect(form.getAttribute("rel")).toContain("noopener");
  });

  it("submits an app shared through a Space into a new tab", async () => {
    listMock.mockResolvedValue({ instances: [app(), teamApp] });
    spacesMock.mockResolvedValue([{ ...acme, role: "member" }]);
    await mount();
    await waitFor(() => headings().includes("Acme"));

    const form = container
      .querySelector<HTMLElement>(".home-screen-section")!
      .querySelector<HTMLFormElement>("form.app-open-form")!;
    expect(form).toBeTruthy();
    expect(form.getAttribute("action")).toBe("/v1/selfhost/surfaces/cinst_team/open");
    expect(form.getAttribute("target")).toBe("_blank");
    expect(form.getAttribute("rel")).toContain("noopener");
  });
});
