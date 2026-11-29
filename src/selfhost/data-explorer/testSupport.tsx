/**
 * The shared test rig for the folder Explorer's DOM suites.
 *
 * Every suite stubs fetch with one responder that answers the Explorer and
 * DataResource routes from in-memory fixtures; nothing leaves the test.
 */
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { vi } from "vitest";
import DataExplorer from "./DataExplorer";
import type {
  DataResourceDetails,
  DataResourceSummary,
  ExplorerFolder,
  ExplorerRoot,
} from "./client";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

export type Reply = {
  ok: boolean;
  status: number;
  json: () => Promise<unknown>;
};

export const jsonReply = (body: unknown): Reply => ({
  ok: true,
  status: 200,
  json: async () => body,
});
export const errorReply = (status: number, code: string): Reply => ({
  ok: false,
  status,
  json: async () => ({ error: code }),
});

export type Recorded = { url: URL; init: RequestInit };
export const requests: Recorded[] = [];
let responder: (url: URL, init: RequestInit) => Reply | undefined = () => undefined;

export function serve(
  handler: (url: URL, init: RequestInit) => Reply | undefined,
): void {
  responder = handler;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
      const url = new URL(String(input), "https://host.example");
      requests.push({ url, init });
      const reply = responder(url, init);
      if (!reply) {
        throw new Error("unexpected request: " + url.pathname + url.search);
      }
      return reply;
    }),
  );
}

export const methodOf = (entry: Recorded) =>
  (entry.init.method ?? "GET").toUpperCase();
export const writes = () => requests.filter((entry) => methodOf(entry) !== "GET");
export const toPath = (path: string) =>
  requests.filter((entry) => entry.url.pathname === path);
export const contentsRequests = () => toPath("/v1/data-explorer/contents");
export const foldersRequests = () => toPath("/v1/data-explorer/folders");
export const searchRequests = () => toPath("/v1/data-explorer/search");
export const appsRequests = () =>
  requests.filter(
    (entry) =>
      methodOf(entry) === "GET" &&
      entry.url.pathname.endsWith("/apps") &&
      entry.url.pathname.startsWith("/v1/data-explorer/"),
  );
export const bodyOf = (entry: Recorded) =>
  typeof entry.init.body === "string"
    ? JSON.parse(entry.init.body)
    : entry.init.body;

export const folder = (
  folder_id: string,
  parent_id: string | null,
  name: string,
): ExplorerFolder => ({
  folder_id,
  parent_id,
  name,
  updated_at: "2026-11-02T09:00:00.000Z",
});

export const resourceFixture = (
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

export const detailsFixture = (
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

export const rootsFixture = (): ExplorerRoot[] => [
  { scope: "user:u1", kind: "user", name: "Ada", can_manage: true },
  {
    scope: "organization:org_1",
    kind: "organization",
    name: "Acme",
    can_manage: true,
  },
  { scope: "shared", kind: "shared", name: "Shared data", can_manage: false },
];

export const foldersFixture = (): Record<string, ExplorerFolder[]> => ({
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

export type PathEntry = { folder_id: string; name: string };

export type ContentsFixture = {
  folders?: ExplorerFolder[];
  resources?: DataResourceSummary[];
  path?: PathEntry[];
  next_cursor?: string | null;
  can_manage?: boolean;
};

export const contentsFixture = (): Record<string, ContentsFixture> => ({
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
  "shared|": {
    folders: [],
    resources: [
      resourceFixture({ resource_id: "dres_shared", display_name: "Shared doc" }),
    ],
    can_manage: false,
  },
});

export type ApiOptions = {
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

export function serveApi(options: ApiOptions = {}): void {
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
        jsonReply({
          folder: folder("dfol_new", body.parent_id ?? null, String(body.name)),
        })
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
    const placementMatch = path.match(
      /^\/v1\/data-explorer\/placements\/([^/]+)$/,
    );
    if (placementMatch && method === "PUT") {
      const body = JSON.parse(String(init.body));
      const id = decodeURIComponent(placementMatch[1] ?? "");
      return options.onPlacement?.(id, body) ?? jsonReply({});
    }
    const appsMatch = path.match(
      /^\/v1\/data-explorer\/resources\/([^/]+)\/apps$/,
    );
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

export let container: HTMLDivElement;
let root: Root | null = null;

export async function flush(ms = 20): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });
}

/** Let a real timer (a long press, a debounce) pass inside act. */
export async function wait(ms: number): Promise<void> {
  await flush(ms);
}

export async function waitFor(
  check: () => boolean,
  timeoutMs = 4000,
): Promise<void> {
  const started = Date.now();
  while (!check()) {
    if (Date.now() - started > timeoutMs) {
      throw new Error("timed out waiting for the Data Explorer");
    }
    await flush();
  }
}

export async function render(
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

export async function unmount(): Promise<void> {
  await act(async () => {
    root?.unmount();
  });
  container?.remove();
  root = null;
}

export function setViewport(narrow: boolean): void {
  vi.stubGlobal(
    "matchMedia",
    vi.fn((query: string) => ({
      matches: narrow,
      media: query,
      onchange: null,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
      dispatchEvent: () => false,
    })),
  );
}

export const text = () => container.textContent ?? "";
export const buttons = (scope: ParentNode = container) =>
  [...scope.querySelectorAll<HTMLButtonElement>("button")];
export const buttonNamed = (name: string, scope: ParentNode = container) =>
  buttons(scope).find((element) => element.textContent?.trim() === name) ?? null;
export const menuItems = () =>
  [...container.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')].map(
    (element) => element.textContent?.trim(),
  );
export const listRows = () => [
  ...container.querySelectorAll<HTMLTableRowElement>(
    ".data-explorer-table tbody tr",
  ),
];
export const rowNamed = (name: string) =>
  listRows().find(
    (row) => row.querySelector(".data-explorer-row-name")?.textContent === name,
  ) ?? null;
export const rowMore = (row: HTMLElement) =>
  row.querySelector<HTMLButtonElement>('button[aria-label="More actions"]')!;
export const treeRoots = () => [
  ...container.querySelectorAll<HTMLElement>(".data-explorer-tree-row--root"),
];
export const treeRootNamed = (name: string) =>
  treeRoots().find(
    (row) => row.querySelector(".data-explorer-tree-name")?.textContent === name,
  ) ?? null;
export const treeLabels = () =>
  [...container.querySelectorAll<HTMLButtonElement>(".data-explorer-tree-label")];
export const treeLabel = (name: string) =>
  treeLabels().find(
    (element) =>
      element.querySelector(".data-explorer-tree-name")?.textContent === name,
  ) ?? null;
export const treeToggle = (label: HTMLElement | null) =>
  label
    ?.closest(".data-explorer-tree-row")
    ?.querySelector<HTMLButtonElement>(".data-explorer-tree-toggle") ?? null;
export const crumbs = () =>
  [...container.querySelectorAll<HTMLButtonElement>(".data-explorer-crumb")].map(
    (element) => element.textContent?.trim(),
  );
export const detailRequests = () =>
  requests.filter(
    (entry) => methodOf(entry) === "GET" && entry.url.pathname.endsWith("/details"),
  );
export const searchInput = () =>
  container.querySelector<HTMLInputElement>('input[aria-label="Search data"]')!;
export const newFolderButton = () => buttonNamed("New folder");
export const dialog = () => container.querySelector<HTMLElement>('[role="dialog"]');
export const nameInput = () =>
  container.querySelector<HTMLInputElement>('input[aria-label="Folder name"]')!;
export const rootRows = () => [
  ...container.querySelectorAll<HTMLButtonElement>(".data-explorer-root-row"),
];
export const rootRowNamed = (name: string) =>
  rootRows().find(
    (element) =>
      element.querySelector(".data-explorer-root-name")?.textContent === name,
  ) ?? null;
export const phoneRows = () => [
  ...container.querySelectorAll<HTMLButtonElement>(
    ".data-explorer-phone-rows .data-explorer-row",
  ),
];
export const phoneRowNamed = (name: string) =>
  phoneRows().find(
    (element) =>
      element.querySelector(".data-explorer-row-name")?.textContent === name,
  ) ?? null;
export const backButton = () =>
  container.querySelector<HTMLButtonElement>('button[aria-label="Back"]');

export async function click(element: Element | null): Promise<void> {
  if (!element) throw new Error("missing element to click");
  await act(async () => {
    (element as HTMLElement).click();
  });
  await flush();
}

export async function typeInto(
  input: HTMLInputElement,
  value: string,
): Promise<void> {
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

export async function pressKey(element: Element, key: string): Promise<void> {
  await act(async () => {
    element.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
  });
  await flush();
}

export async function rightClick(element: Element): Promise<void> {
  await act(async () => {
    element.dispatchEvent(
      new MouseEvent("contextmenu", { bubbles: true, clientX: 10, clientY: 20 }),
    );
  });
  await flush();
}

export async function pressPointer(
  element: Element,
  type: "pointerdown" | "pointerup" | "pointermove" | "pointercancel",
  point: { x: number; y: number } = { x: 10, y: 10 },
): Promise<void> {
  await act(async () => {
    element.dispatchEvent(
      new PointerEvent(type, {
        bubbles: true,
        cancelable: true,
        clientX: point.x,
        clientY: point.y,
        pointerType: "touch",
      }),
    );
  });
  await flush();
}

export async function openMore(row: HTMLElement): Promise<void> {
  await click(rowMore(row));
  await waitFor(() => menuItems().length > 0);
}
