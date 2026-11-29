// @vitest-environment jsdom
//
// The folder explorer on a wide screen: the roots and the lazily loaded tree,
// the breadcrumb, the location's list with folders before Resources, the sort,
// the folder dialogs, the row menus, the properties panel and search.
// fetch is a stub; nothing leaves the test.
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import DataExplorer from "./DataExplorer";
import type {
  DataResourceDetails,
  DataResourceSummary,
  ExplorerFolder,
  ExplorerRoot,
} from "./client";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Reply = {
  ok: boolean;
  status: number;
  json: () => Promise<unknown>;
};

const jsonReply = (body: unknown): Reply => ({
  ok: true,
  status: 200,
  json: async () => body,
});
const errorReply = (status: number, code: string): Reply => ({
  ok: false,
  status,
  json: async () => ({ error: code }),
});

type Recorded = { url: URL; init: RequestInit };
const requests: Recorded[] = [];
let responder: (url: URL, init: RequestInit) => Reply | undefined = () => undefined;

function serve(handler: (url: URL, init: RequestInit) => Reply | undefined): void {
  responder = handler;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
      const url = new URL(String(input), "https://host.example");
      requests.push({ url, init });
      const reply = responder(url, init);
      if (!reply) throw new Error("unexpected request: " + url.pathname + url.search);
      return reply;
    }),
  );
}

const methodOf = (entry: Recorded) => (entry.init.method ?? "GET").toUpperCase();
const writes = () => requests.filter((entry) => methodOf(entry) !== "GET");
const toPath = (path: string) =>
  requests.filter((entry) => entry.url.pathname === path);
const contentsRequests = () => toPath("/v1/data-explorer/contents");
const foldersRequests = () => toPath("/v1/data-explorer/folders");
const searchRequests = () => toPath("/v1/data-explorer/search");
const bodyOf = (entry: Recorded) =>
  typeof entry.init.body === "string" ? JSON.parse(entry.init.body) : entry.init.body;

const folder = (
  folder_id: string,
  parent_id: string | null,
  name: string,
): ExplorerFolder => ({
  folder_id,
  parent_id,
  name,
  updated_at: "2026-11-02T09:00:00.000Z",
});

const resourceFixture = (
  overrides: Partial<DataResourceSummary> = {},
): DataResourceSummary => ({
  resource_id: "dres_notes",
  display_name: "Notes",
  protocol_ref: "json",
  authority_kind: "hosted",
  lifecycle: "independent",
  owner_kind: "user",
  owner_id: "u1",
  access_epoch: 1,
  byte_size: 128,
  updated_at: "2026-11-01T10:00:00.000Z",
  instance_id: null,
  connected_app_count: 0,
  binding_count: 0,
  connected_apps: [],
  owner: { kind: "personal", display_name: "Ada" },
  ...overrides,
});

const detailsFixture = (
  overrides: Partial<DataResourceDetails> = {},
): DataResourceDetails => ({
  ...resourceFixture(),
  revision: 2,
  can_edit_description: true,
  has_schema_description: false,
  connected_apps: [],
  hidden_connected_apps: 0,
  grants: { items: [], hidden_count: 0 },
  viewer_can: { read: true, manage: false, delete: false, export: false },
  ...overrides,
});

const rootsFixture = (): ExplorerRoot[] => [
  { scope: "user:u1", kind: "user", name: "Ada", can_manage: true },
  {
    scope: "organization:org_1",
    kind: "organization",
    name: "Acme",
    can_manage: true,
  },
  { scope: "shared", kind: "shared", name: "Shared data", can_manage: false },
];

const foldersFixture = (): Record<string, ExplorerFolder[]> => ({
  "user:u1": [
    folder("dfol_work", null, "Work"),
    folder("dfol_reports", "dfol_work", "Reports"),
  ],
  "organization:org_1": [
    folder("dfol_engineering", null, "Engineering"),
    folder("dfol_design", "dfol_engineering", "Design"),
    folder("dfol_specs", "dfol_design", "Specs"),
  ],
  shared: [],
});

type PathEntry = { folder_id: string; name: string };

type ContentsFixture = {
  folders?: ExplorerFolder[];
  resources?: DataResourceSummary[];
  path?: PathEntry[];
  next_cursor?: string | null;
  can_manage?: boolean;
};

const contentsFixture = (): Record<string, ContentsFixture> => ({
  "user:u1|": {
    folders: [folder("dfol_work", null, "Work")],
    resources: [resourceFixture()],
  },
  "user:u1|dfol_work": {
    folders: [],
    resources: [
      resourceFixture({ resource_id: "dres_budget", display_name: "Budget" }),
    ],
    path: [{ folder_id: "dfol_work", name: "Work" }],
  },
  "organization:org_1|": {
    folders: [folder("dfol_engineering", null, "Engineering")],
    resources: [],
  },
  "organization:org_1|dfol_engineering": {
    folders: [folder("dfol_design", "dfol_engineering", "Design")],
    resources: [
      resourceFixture({ resource_id: "dres_team", display_name: "Team Notes" }),
    ],
    path: [{ folder_id: "dfol_engineering", name: "Engineering" }],
  },
  "organization:org_1|dfol_design": {
    folders: [folder("dfol_specs", "dfol_design", "Specs")],
    resources: [],
    path: [
      { folder_id: "dfol_engineering", name: "Engineering" },
      { folder_id: "dfol_design", name: "Design" },
    ],
  },
  "organization:org_1|dfol_specs": {
    folders: [],
    resources: [],
    path: [
      { folder_id: "dfol_engineering", name: "Engineering" },
      { folder_id: "dfol_design", name: "Design" },
      { folder_id: "dfol_specs", name: "Specs" },
    ],
  },
  "shared|": {
    folders: [],
    resources: [
      resourceFixture({ resource_id: "dres_shared", display_name: "Shared doc" }),
    ],
    can_manage: false,
  },
});

type ApiOptions = {
  roots?: ExplorerRoot[];
  folders?: Record<string, ExplorerFolder[]>;
  contents?: Record<string, ContentsFixture>;
  search?: unknown;
  apps?: Record<string, unknown>;
  details?: Record<string, unknown>;
  onCreateFolder?: (body: Record<string, unknown>) => Reply;
  onRenameFolder?: (folderId: string, body: Record<string, unknown>) => Reply;
  onDeleteFolder?: (folderId: string) => Reply;
  onPlacement?: (resourceId: string, body: Record<string, unknown>) => Reply;
  onDefaultApp?: (resourceId: string, body: Record<string, unknown>) => Reply;
};

function serveApi(options: ApiOptions = {}): void {
  const roots = options.roots ?? rootsFixture();
  const folders = options.folders ?? foldersFixture();
  const contents = options.contents ?? contentsFixture();
  serve((url, init) => {
    const method = (init.method ?? "GET").toUpperCase();
    const path = url.pathname;
    if (method === "GET" && path === "/v1/data-explorer/roots") {
      return jsonReply({ roots });
    }
    if (method === "GET" && path === "/v1/data-explorer/folders") {
      const scope = url.searchParams.get("scope") ?? "";
      return jsonReply({
        scope,
        can_manage: scope === "user:u1" || scope.startsWith("organization:"),
        folders: folders[scope] ?? [],
      });
    }
    if (method === "GET" && path === "/v1/data-explorer/contents") {
      const scope = url.searchParams.get("scope") ?? "";
      const current = url.searchParams.get("folder") ?? "";
      const found = contents[scope + "|" + current] ?? {};
      return jsonReply({
        scope,
        folder: current ? { folder_id: current, name: current } : null,
        path: found.path ?? [],
        can_manage:
          found.can_manage ??
          (scope === "user:u1" || scope.startsWith("organization:")),
        folders: found.folders ?? [],
        resources: found.resources ?? [],
        next_cursor: found.next_cursor ?? null,
      });
    }
    if (method === "GET" && path === "/v1/data-explorer/search") {
      return jsonReply(options.search ?? { folders: [], resources: [] });
    }
    if (method === "POST" && path === "/v1/data-explorer/folders") {
      const body = JSON.parse(String(init.body));
      return (
        options.onCreateFolder?.(body) ??
        jsonReply({ folder: folder("dfol_new", body.parent_id ?? null, body.name) })
      );
    }
    const folderMatch = path.match(/^\/v1\/data-explorer\/folders\/([^/]+)$/);
    if (folderMatch && method === "PATCH") {
      const body = JSON.parse(String(init.body));
      const id = decodeURIComponent(folderMatch[1] ?? "");
      return (
        options.onRenameFolder?.(id, body) ??
        jsonReply({ folder: folder(id, null, "Moved") })
      );
    }
    if (folderMatch && method === "DELETE") {
      const id = decodeURIComponent(folderMatch[1] ?? "");
      return (
        options.onDeleteFolder?.(id) ??
        jsonReply({ deleted_folders: 1, moved_resources: 0, moved_to: null })
      );
    }
    const placementMatch = path.match(/^\/v1\/data-explorer\/placements\/([^/]+)$/);
    if (placementMatch && method === "PUT") {
      const body = JSON.parse(String(init.body));
      const id = decodeURIComponent(placementMatch[1] ?? "");
      return options.onPlacement?.(id, body) ?? jsonReply({});
    }
    const appsMatch = path.match(/^\/v1\/data-explorer\/resources\/([^/]+)\/apps$/);
    if (appsMatch && method === "GET") {
      const id = decodeURIComponent(appsMatch[1] ?? "");
      return jsonReply(
        options.apps?.[id] ?? { default_instance_id: null, candidates: [] },
      );
    }
    const defaultMatch = path.match(
      /^\/v1\/data-explorer\/resources\/([^/]+)\/default-app$/,
    );
    if (defaultMatch && method === "PUT") {
      const id = decodeURIComponent(defaultMatch[1] ?? "");
      const body = JSON.parse(String(init.body));
      return options.onDefaultApp?.(id, body) ?? jsonReply({});
    }
    if (method === "GET" && path.endsWith("/details")) {
      const id = decodeURIComponent(path.split("/")[3] ?? "");
      return jsonReply(
        options.details?.[id] ?? detailsFixture({ resource_id: id || "dres_notes" }),
      );
    }
    if (method === "GET" && path.endsWith("/description")) {
      const id = decodeURIComponent(path.split("/")[3] ?? "");
      return jsonReply({
        resource_id: id,
        description: "// what this data is",
        description_version: 1,
        updated_at: null,
      });
    }
    if (path.startsWith("/v1/data-resources/") && method === "GET") {
      const id = decodeURIComponent(path.split("/")[3] ?? "");
      return jsonReply({
        resource_id: id,
        protocol: "json",
        revision: 1,
        byte_size: 10,
        document: { hello: "world" },
      });
    }
    return undefined;
  });
}

let container: HTMLDivElement;
let root: Root | null = null;

async function flush(ms = 20): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });
}

async function waitFor(check: () => boolean, timeoutMs = 4000): Promise<void> {
  const started = Date.now();
  while (!check()) {
    if (Date.now() - started > timeoutMs) {
      throw new Error("timed out waiting for the Data Explorer");
    }
    await flush();
  }
}

async function render(
  props: {
    onOpenApp?: (instanceId: string) => void;
    onOpenLibrary?: () => void;
  } = {},
): Promise<void> {
  container = document.createElement("div");
  document.body.appendChild(container);
  await act(async () => {
    root = createRoot(container);
    root.render(createElement(DataExplorer, props));
  });
  await flush();
}

async function unmount(): Promise<void> {
  await act(async () => {
    root?.unmount();
  });
  container?.remove();
  root = null;
}

const text = () => container.textContent ?? "";
const buttons = (scope: ParentNode = container) =>
  [...scope.querySelectorAll<HTMLButtonElement>("button")];
const buttonNamed = (name: string, scope: ParentNode = container) =>
  buttons(scope).find((element) => element.textContent?.trim() === name) ?? null;
const menuItems = () =>
  [...container.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')].map(
    (element) => element.textContent?.trim(),
  );
const listRows = () => [
  ...container.querySelectorAll<HTMLTableRowElement>(
    ".data-explorer-table tbody tr",
  ),
];
const rowNamed = (name: string) =>
  listRows().find(
    (row) => row.querySelector(".data-explorer-row-name")?.textContent === name,
  ) ?? null;
const rowMore = (row: HTMLElement) =>
  row.querySelector<HTMLButtonElement>('button[aria-label="More actions"]')!;
const treeRoots = () => [
  ...container.querySelectorAll<HTMLElement>(".data-explorer-tree-row--root"),
];
const treeRootNamed = (name: string) =>
  treeRoots().find(
    (row) => row.querySelector(".data-explorer-tree-name")?.textContent === name,
  ) ?? null;
const treeLabels = () =>
  [...container.querySelectorAll<HTMLButtonElement>(".data-explorer-tree-label")];
const treeLabel = (name: string) =>
  treeLabels().find(
    (element) =>
      element.querySelector(".data-explorer-tree-name")?.textContent === name,
  ) ?? null;
const treeToggle = (label: HTMLElement | null) =>
  label?.closest(".data-explorer-tree-row")?.querySelector<HTMLButtonElement>(
    ".data-explorer-tree-toggle",
  ) ?? null;
const crumbs = () =>
  [...container.querySelectorAll<HTMLButtonElement>(".data-explorer-crumb")].map(
    (element) => element.textContent?.trim(),
  );
const detailRequests = () =>
  requests.filter(
    (entry) => methodOf(entry) === "GET" && entry.url.pathname.endsWith("/details"),
  );

async function click(element: Element | null): Promise<void> {
  if (!element) throw new Error("missing element to click");
  await act(async () => {
    (element as HTMLElement).click();
  });
  await flush();
}

async function typeInto(input: HTMLInputElement, value: string): Promise<void> {
  await act(async () => {
    const setter = Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )!.set!;
    setter.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await flush();
}

async function pressKey(element: Element, key: string): Promise<void> {
  await act(async () => {
    element.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
  });
  await flush();
}

async function rightClick(element: Element): Promise<void> {
  await act(async () => {
    element.dispatchEvent(
      new MouseEvent("contextmenu", { bubbles: true, clientX: 10, clientY: 20 }),
    );
  });
  await flush();
}

async function openMore(row: HTMLElement): Promise<void> {
  await click(rowMore(row));
  await waitFor(() => menuItems().length > 0);
}

const searchInput = () =>
  container.querySelector<HTMLInputElement>('input[aria-label="Search data"]')!;
const newFolderButton = () => buttonNamed("New folder");
const dialog = () => container.querySelector<HTMLElement>('[role="dialog"]');
const nameInput = () =>
  container.querySelector<HTMLInputElement>('input[aria-label="Folder name"]')!;

beforeEach(() => {
  requests.length = 0;
  vi.stubGlobal(
    "matchMedia",
    vi.fn((query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
      dispatchEvent: () => false,
    })),
  );
});

afterEach(async () => {
  await unmount();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  document.body.innerHTML = "";
});

describe("the Explorer's roots and tree", () => {
  it("draws the person's root, each organization, then the shared data", async () => {
    serveApi();
    await render();
    await waitFor(() => treeRoots().length === 3);
    expect(
      treeRoots().map(
        (row) => row.querySelector(".data-explorer-tree-name")?.textContent,
      ),
    ).toEqual(["Your data", "Acme", "Shared data"]);
    expect(treeToggle(treeRootNamed("Shared data") as HTMLElement)).toBeNull();
    expect(crumbs()).toEqual(["Data", "Your data"]);
    await waitFor(() => rowNamed("Notes") !== null);
  });

  it("loads a scope's folders when it is first expanded, not before", async () => {
    serveApi();
    await render();
    await waitFor(() => treeRoots().length === 3);
    const scopes = () =>
      foldersRequests().map((entry) => entry.url.searchParams.get("scope"));
    expect(scopes()).toEqual(["user:u1"]);

    await click(treeToggle(treeRootNamed("Acme")));
    await waitFor(() => scopes().includes("organization:org_1"));
    expect(treeLabel("Engineering")).not.toBeNull();
    await click(treeToggle(treeRootNamed("Acme")));
    await click(treeToggle(treeRootNamed("Acme")));
    await flush();
    expect(
      scopes().filter((scope) => scope === "organization:org_1"),
    ).toHaveLength(1);
  });

  it("shows an organization's folders three levels deep", async () => {
    serveApi();
    await render();
    await waitFor(() => treeRoots().length === 3);
    await click(treeToggle(treeRootNamed("Acme")));
    await waitFor(() => treeLabel("Engineering") !== null);
    expect(treeLabel("Design")).toBeNull();

    await click(treeToggle(treeLabel("Engineering")));
    await waitFor(() => treeLabel("Design") !== null);
    expect(treeLabel("Specs")).toBeNull();

    await click(treeToggle(treeLabel("Design")));
    await waitFor(() => treeLabel("Specs") !== null);
  });

  it("navigates from the tree and updates the breadcrumb and the list", async () => {
    serveApi();
    await render();
    await waitFor(() => treeRoots().length === 3);
    await click(treeToggle(treeRootNamed("Acme")));
    await waitFor(() => treeLabel("Engineering") !== null);
    await click(treeLabel("Engineering"));
    await waitFor(() => rowNamed("Team Notes") !== null);
    expect(crumbs()).toEqual(["Data", "Acme", "Engineering"]);
    const last = contentsRequests().at(-1)!;
    expect(last.url.searchParams.get("scope")).toBe("organization:org_1");
    expect(last.url.searchParams.get("folder")).toBe("dfol_engineering");
    expect(
      treeToggle(treeRootNamed("Acme"))?.getAttribute("aria-expanded"),
    ).toBe("true");
  });
});

describe("the location's list", () => {
  it("lists folders before Resources", async () => {
    serveApi();
    await render();
    await waitFor(() => listRows().length === 2);
    expect(
      listRows().map(
        (row) =>
          row.querySelector(".data-explorer-row-name")?.textContent +
          "|" +
          row.querySelector(".data-explorer-row-kind")?.textContent,
      ),
    ).toEqual(["Work|Folder", "Notes|Data"]);
  });

  it("names a Task Board Resource as a task board", async () => {
    serveApi({
      contents: {
        ...contentsFixture(),
        "user:u1|": {
          folders: [],
          resources: [
            resourceFixture({
              display_name: "Board",
              protocol_ref: "todo.board@1",
            }),
          ],
        },
      },
    });
    await render();
    await waitFor(() => listRows().length === 1);
    expect(
      listRows()[0].querySelector(".data-explorer-row-kind")?.textContent,
    ).toBe("Task board");
  });

  it("sorts by name, then back to last updated", async () => {
    serveApi();
    await render();
    await waitFor(() => listRows().length === 2);
    await click(buttonNamed("Name"));
    await waitFor(
      () => contentsRequests().at(-1)?.url.searchParams.get("sort") === "name_asc",
    );
    await click(buttonNamed("Name"));
    await waitFor(
      () =>
        contentsRequests().at(-1)?.url.searchParams.get("sort") === "updated_desc",
    );
  });

  it("says when the folder is empty", async () => {
    serveApi({
      contents: {
        ...contentsFixture(),
        "user:u1|dfol_work": {
          folders: [],
          resources: [],
          path: [{ folder_id: "dfol_work", name: "Work" }],
        },
      },
    });
    await render();
    await waitFor(() => rowNamed("Work") !== null);
    await click(rowNamed("Work"));
    await waitFor(() => text().includes("This folder is empty"));
    expect(contentsRequests().at(-1)?.url.searchParams.get("folder")).toBe(
      "dfol_work",
    );
  });

  it("loads the next page with the API cursor", async () => {
    serveApi({
      contents: {
        ...contentsFixture(),
        "user:u1|": {
          folders: [],
          resources: [resourceFixture({ display_name: "First" })],
          next_cursor: "cursor_1",
        },
      },
    });
    await render();
    await waitFor(() => buttonNamed("Load more") !== null);
    await click(buttonNamed("Load more"));
    await waitFor(
      () =>
        contentsRequests().at(-1)?.url.searchParams.get("after") === "cursor_1",
    );
  });
});

describe("folder dialogs", () => {
  it("creates a folder under the current location", async () => {
    serveApi();
    await render();
    await waitFor(() => newFolderButton() !== null);
    await click(newFolderButton());
    expect(dialog()).not.toBeNull();
    await typeInto(nameInput(), "Reports");
    await click(buttonNamed("Create"));
    await waitFor(() =>
      writes().some((entry) => entry.url.pathname === "/v1/data-explorer/folders"),
    );
    const post = writes().find(
      (entry) => entry.url.pathname === "/v1/data-explorer/folders",
    )!;
    expect(bodyOf(post)).toEqual({
      scope: "user:u1",
      parent_id: null,
      name: "Reports",
    });
    await waitFor(() => dialog() === null);
  });

  it("keeps the create dialog open and says the name is taken", async () => {
    serveApi({ onCreateFolder: () => errorReply(409, "folder_name_taken") });
    await render();
    await waitFor(() => newFolderButton() !== null);
    await click(newFolderButton());
    await typeInto(nameInput(), "Work");
    await click(buttonNamed("Create"));
    await waitFor(() =>
      text().includes("A folder with that name already exists."),
    );
    expect(dialog()).not.toBeNull();
  });

  it("renames a folder from its row menu", async () => {
    serveApi();
    await render();
    await waitFor(() => rowNamed("Work") !== null);
    await openMore(rowNamed("Work")!);
    await click(buttonNamed("Rename"));
    await waitFor(() => dialog() !== null);
    await typeInto(nameInput(), "Archive");
    await click(buttonNamed("Save"));
    await waitFor(() =>
      writes().some(
        (entry) =>
          methodOf(entry) === "PATCH" &&
          entry.url.pathname === "/v1/data-explorer/folders/dfol_work",
      ),
    );
    const patch = writes().find(
      (entry) => entry.url.pathname === "/v1/data-explorer/folders/dfol_work",
    )!;
    expect(bodyOf(patch)).toEqual({ name: "Archive" });
  });

  it("offers no destination inside the folder being moved", async () => {
    serveApi();
    await render();
    await waitFor(() => rowNamed("Work") !== null);
    await openMore(rowNamed("Work")!);
    await click(buttonNamed("Move"));
    await waitFor(() => dialog() !== null);
    const destination = (name: string) =>
      [
        ...container.querySelectorAll<HTMLButtonElement>(
          ".data-explorer-move-row",
        ),
      ].find(
        (element) =>
          element.querySelector(".data-explorer-move-name")?.textContent === name,
      )!;
    expect(destination("Work").disabled).toBe(true);
    expect(destination("Reports").disabled).toBe(true);
    expect(destination("Your data").disabled).toBe(false);
  });

  it("moves a folder to the root", async () => {
    serveApi();
    await render();
    await waitFor(() => rowNamed("Work") !== null);
    await openMore(rowNamed("Work")!);
    await click(buttonNamed("Move"));
    await waitFor(() => dialog() !== null);
    await click(buttonNamed("Move", dialog()!));
    await waitFor(() =>
      writes().some(
        (entry) =>
          methodOf(entry) === "PATCH" &&
          entry.url.pathname === "/v1/data-explorer/folders/dfol_work",
      ),
    );
    expect(
      bodyOf(writes().find((entry) => methodOf(entry) === "PATCH")!),
    ).toEqual({ parent_id: null });
  });

  it("deletes a folder only after saying the data inside is kept", async () => {
    serveApi({
      onDeleteFolder: () =>
        jsonReply({ deleted_folders: 2, moved_resources: 3, moved_to: null }),
    });
    await render();
    await waitFor(() => rowNamed("Work") !== null);
    await openMore(rowNamed("Work")!);
    await click(buttonNamed("Delete"));
    await waitFor(() => dialog() !== null);
    expect(dialog()!.textContent).toContain("The data inside is not deleted");
    expect(dialog()!.textContent).toContain("Your data");
    await click(buttonNamed("Delete", dialog()!));
    await waitFor(() => text().includes("3 items were moved to Your data."));
    expect(
      writes().some(
        (entry) =>
          methodOf(entry) === "DELETE" &&
          entry.url.pathname === "/v1/data-explorer/folders/dfol_work",
      ),
    ).toBe(true);
  });
});

describe("moving a Resource", () => {
  it("puts it in the chosen folder with the placement route", async () => {
    serveApi();
    await render();
    await waitFor(() => rowNamed("Notes") !== null);
    await openMore(rowNamed("Notes")!);
    await click(buttonNamed("Move"));
    await waitFor(() => dialog() !== null);
    await click(
      [
        ...container.querySelectorAll<HTMLButtonElement>(
          ".data-explorer-move-row",
        ),
      ].find(
        (element) =>
          element.querySelector(".data-explorer-move-name")?.textContent === "Work",
      )!,
    );
    await click(buttonNamed("Move", dialog()!));
    await waitFor(() =>
      writes().some(
        (entry) =>
          entry.url.pathname === "/v1/data-explorer/placements/dres_notes",
      ),
    );
    expect(
      bodyOf(
        writes().find((entry) => entry.url.pathname.includes("/placements/"))!,
      ),
    ).toEqual({ folder_id: "dfol_work" });
  });
});

describe("the row menu", () => {
  it("opens on right click and closes on Escape, returning focus to the row", async () => {
    serveApi();
    await render();
    await waitFor(() => rowNamed("Notes") !== null);
    const row = rowNamed("Notes")!;
    await rightClick(row);
    await waitFor(() => menuItems().length > 0);
    expect(menuItems()).toContain("Properties");
    await act(async () => {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    });
    await flush();
    expect(container.querySelector('[role="menu"]')).toBeNull();
    expect(document.activeElement).toBe(row);
  });

  it("opens from the row's ⋯ button and moves through items with the arrow keys", async () => {
    serveApi();
    await render();
    await waitFor(() => rowNamed("Notes") !== null);
    await openMore(rowNamed("Notes")!);
    expect(menuItems()).toEqual([
      "Open",
      "Open in another app",
      "Move",
      "Properties",
    ]);
    const entries = [
      ...container.querySelectorAll<HTMLButtonElement>('[role="menuitem"]'),
    ];
    expect(document.activeElement).toBe(entries[0]);
    await pressKey(entries[0], "ArrowDown");
    expect(document.activeElement).toBe(entries[1]);
    await pressKey(entries[1], "Escape");
    expect(container.querySelector('[role="menu"]')).toBeNull();
  });

  it("offers no management action in a shared location", async () => {
    serveApi();
    await render();
    await waitFor(() => treeLabel("Shared data") !== null);
    await click(treeLabel("Shared data"));
    await waitFor(() => rowNamed("Shared doc") !== null);
    await click(rowMore(rowNamed("Shared doc")!));
    await waitFor(() => menuItems().length > 0);
    expect(menuItems()).toEqual(["Open", "Open in another app", "Properties"]);
  });
});

describe("the properties panel", () => {
  it("is not drawn until asked for and closes on navigation", async () => {
    serveApi();
    await render();
    await waitFor(() => rowNamed("Notes") !== null);
    expect(container.querySelector(".data-explorer-properties")).toBeNull();
    expect(rowNamed("Work")).not.toBeNull();

    await rightClick(rowNamed("Notes")!);
    await waitFor(() => menuItems().includes("Properties"));
    await click(buttonNamed("Properties"));
    await waitFor(
      () => container.querySelector(".data-explorer-properties") !== null,
    );
    expect(
      container.querySelector(".data-explorer-properties-title")?.textContent,
    ).toBe("Notes");
    await waitFor(() => detailRequests().length > 0);
    await waitFor(() => text().includes("// what this data is"));

    await click(treeLabel("Work"));
    await waitFor(
      () => container.querySelector(".data-explorer-properties") === null,
    );
  });
});

describe("search", () => {
  it("replaces the list with results that say where each one is filed", async () => {
    serveApi({
      search: {
        folders: [
          {
            folder_id: "dfol_specs",
            parent_id: "dfol_design",
            name: "Specs",
            updated_at: "2026-11-02T09:00:00.000Z",
            scope: "organization:org_1",
            path: [
              { folder_id: "dfol_engineering", name: "Engineering" },
              { folder_id: "dfol_design", name: "Design" },
            ],
          },
        ],
        resources: [
          {
            resource_id: "dres_team",
            display_name: "Team Notes",
            protocol_ref: "json",
            scope: "organization:org_1",
            path: [{ folder_id: "dfol_engineering", name: "Engineering" }],
          },
        ],
      },
    });
    await render();
    await waitFor(() => rowNamed("Notes") !== null);
    await typeInto(searchInput(), "spec");
    await waitFor(() => searchRequests().length > 0);
    expect(searchRequests()[0].url.searchParams.get("q")).toBe("spec");
    await waitFor(() => text().includes("Specs"));
    const places = [
      ...container.querySelectorAll(".data-explorer-search-place"),
    ].map((element) => element.textContent);
    expect(places).toContain("Acme › Engineering › Design");
    expect(places).toContain("Acme › Engineering");

    await click(
      [
        ...container.querySelectorAll<HTMLButtonElement>(
          ".data-explorer-search-row",
        ),
      ].find((element) => element.textContent?.includes("Specs"))!,
    );
    await waitFor(() => crumbs().includes("Specs"));
    expect(contentsRequests().at(-1)?.url.searchParams.get("folder")).toBe(
      "dfol_specs",
    );
    expect(searchInput().value).toBe("");
  });
});
