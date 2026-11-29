/**
 * The Data Explorer's reads and writes of DataResources.
 *
 * The self-hosted installation serves these routes on this page's own origin,
 * behind its ordinary session cookie, so there is no token and no other base
 * URL: the same-origin fetch in \`selfhostRequest\` is the whole transport.
 *
 * A response is read defensively. The list gains fields over time (an
 * \`owner.kind\` this build does not know yet is one example), and a row that
 * is missing a field is still a row somebody may need to see. Only a missing
 * identity makes an entry undrawable.
 */
import {
  arrayOf,
  recordOf,
  SelfhostApiError,
  selfhostRequest,
  textOf,
} from "../selfhostApi";

/** The collection the Explorer reads. Also the prefix of every action below. */
export const DATA_RESOURCES_PATH = "/v1/data-resources";

/** One page of the directory; the API caps a page at 100 rows. */
export const DATA_RESOURCES_PAGE_SIZE = 30;

/** Which half of the directory the person is looking at. */
export type DataOwnerView = "personal" | "shared";

/** The two orders the API offers. */
export type DataSort = "updated_desc" | "name_asc";

/** Who a Resource belongs to, as far as this build needs to draw it. */
export interface DataOwnerSummary {
  /** "personal" | "organization" | "remote" | "user", or a newer kind. */
  kind: string;
  display_name: string | null;
}

/** One app the viewer can open that uses a Resource, as the list names it. */
export interface DataResourceAppLink {
  instance_id: string;
  display_name: string | null;
}

/** One row of the directory. */
export interface DataResourceSummary {
  resource_id: string;
  display_name: string | null;
  protocol_ref: string;
  authority_kind: string;
  lifecycle: string;
  owner_kind: string;
  owner_id: string;
  access_epoch: number;
  byte_size: number;
  updated_at: string | null;
  instance_id: string | null;
  connected_app_count: number;
  binding_count: number;
  /** The apps the viewer can open that use this Resource (at most 5). */
  connected_apps: DataResourceAppLink[];
  owner: DataOwnerSummary;
}

export interface DataResourcePage {
  resources: DataResourceSummary[];
  next_cursor: string | null;
}

/** One app connected through a Binding, as the details screen may see it. */
export interface ConnectedApp {
  binding_id: string;
  instance_id: string;
  app_display_name: string | null;
  port_name: string;
  scope: string;
  max_access: string;
  /** "document" or "operations". */
  scope_kind: string;
  operations: string[];
}

export interface GrantPermissions {
  read: boolean;
  write: boolean;
  connect: boolean;
  manage: boolean;
}

/** One grant the viewer is allowed to see. */
export interface DataResourceGrant {
  grant_id: string;
  /** "user" | "instance" | "organization", or a newer kind. */
  subject_kind: string;
  subject_id: string;
  permissions: GrantPermissions;
  /** "document" or "operations". */
  scope: string;
  operations: string[];
  grant_epoch: number;
  status: string;
}

/** What the signed-in person may do to this Resource. */
export interface ViewerCan {
  read: boolean;
  manage: boolean;
  delete: boolean;
  export: boolean;
}

export interface DataResourceDetails
  extends Omit<DataResourceSummary, "connected_apps"> {
  revision: number | null;
  can_edit_description: boolean;
  has_schema_description: boolean;
  connected_apps: ConnectedApp[];
  hidden_connected_apps: number;
  grants: { items: DataResourceGrant[]; hidden_count: number };
  viewer_can: ViewerCan;
}

/** The head document, when the viewer may read it. */
export interface DataResourceDocument {
  document: unknown;
  protocol: string | null;
  revision: number | null;
  byte_size: number | null;
}

type RequestOptions = {
  /** Injected in tests; the screen uses the page's own fetch. */
  fetch?: typeof fetch;
  signal?: AbortSignal;
};

function numberOr(value: unknown, fallback = 0): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function booleanOf(value: unknown): boolean {
  return value === true;
}

function stringsOf(value: unknown): string[] {
  return arrayOf(value).filter((entry): entry is string => typeof entry === "string");
}

/**
 * One app link on a list row, or null when it does not name an app instance.
 *
 * The list gains fields over time, and a link without an Instance names
 * nothing this screen can open or show, so it is dropped rather than drawn.
 */
function parseResourceAppLink(value: unknown): DataResourceAppLink | null {
  const raw = recordOf(value);
  const instanceId = textOf(raw.instance_id);
  if (!instanceId) return null;
  return {
    instance_id: instanceId,
    display_name: textOf(raw.display_name),
  };
}

/** One row, or null when the response does not name a Resource. */
export function parseResourceSummary(value: unknown): DataResourceSummary | null {
  const raw = recordOf(value);
  const resourceId = textOf(raw.resource_id);
  if (!resourceId) return null;
  const owner = recordOf(raw.owner);
  return {
    resource_id: resourceId,
    display_name: textOf(raw.display_name),
    protocol_ref: textOf(raw.protocol_ref) ?? "",
    authority_kind: textOf(raw.authority_kind) ?? "",
    lifecycle: textOf(raw.lifecycle) ?? "",
    owner_kind: textOf(raw.owner_kind) ?? "",
    owner_id: textOf(raw.owner_id) ?? "",
    access_epoch: numberOr(raw.access_epoch),
    byte_size: numberOr(raw.byte_size),
    updated_at: textOf(raw.updated_at),
    instance_id: textOf(raw.instance_id),
    connected_app_count: numberOr(raw.connected_app_count),
    binding_count: numberOr(raw.binding_count),
    connected_apps: arrayOf(raw.connected_apps)
      .map(parseResourceAppLink)
      .filter((entry): entry is DataResourceAppLink => entry !== null),
    owner: {
      // Kept as free text on purpose: an API newer than this build may name an
      // owner kind this build has no sentence for, and the row must still draw.
      kind: textOf(owner.kind) ?? "unknown",
      display_name: textOf(owner.display_name),
    },
  };
}

function parseConnectedApp(value: unknown): ConnectedApp | null {
  const raw = recordOf(value);
  const bindingId = textOf(raw.binding_id);
  const instanceId = textOf(raw.instance_id);
  if (!bindingId || !instanceId) return null;
  return {
    binding_id: bindingId,
    instance_id: instanceId,
    app_display_name: textOf(raw.app_display_name),
    port_name: textOf(raw.port_name) ?? "",
    scope: textOf(raw.scope) ?? "",
    max_access: textOf(raw.max_access) ?? "",
    scope_kind: textOf(raw.scope_kind) ?? "document",
    operations: stringsOf(raw.operations),
  };
}

function parseGrant(value: unknown): DataResourceGrant | null {
  const raw = recordOf(value);
  const grantId = textOf(raw.grant_id);
  if (!grantId) return null;
  const permissions = recordOf(raw.permissions);
  return {
    grant_id: grantId,
    subject_kind: textOf(raw.subject_kind) ?? "",
    subject_id: textOf(raw.subject_id) ?? "",
    permissions: {
      read: booleanOf(permissions.read),
      write: booleanOf(permissions.write),
      connect: booleanOf(permissions.connect),
      manage: booleanOf(permissions.manage),
    },
    scope: textOf(raw.scope) ?? "document",
    operations: stringsOf(raw.operations),
    grant_epoch: numberOr(raw.grant_epoch),
    status: textOf(raw.status) ?? "",
  };
}

function parseViewerCan(value: unknown): ViewerCan {
  const raw = recordOf(value);
  return {
    read: booleanOf(raw.read),
    manage: booleanOf(raw.manage),
    delete: booleanOf(raw.delete),
    export: booleanOf(raw.export),
  };
}

/**
 * The App that does the most with the data first — writing before reading,
 * then more operations — the order the list's `connected_apps` uses, so the
 * row and its details name and open the same App (the one that keeps the
 * data, not one that only reads a part of it).
 */
export function byWhatTheAppDoes(a: ConnectedApp, b: ConnectedApp): number {
  const writes = (app: ConnectedApp) => (app.max_access === "read_write" ? 1 : 0);
  return (
    writes(b) - writes(a) ||
    b.operations.length - a.operations.length ||
    (a.app_display_name ?? "").localeCompare(b.app_display_name ?? "") ||
    a.instance_id.localeCompare(b.instance_id)
  );
}

/** The details screen's answer, or null when the response names no Resource. */
export function parseResourceDetails(payload: unknown): DataResourceDetails | null {
  const summary = parseResourceSummary(payload);
  if (!summary) return null;
  const raw = recordOf(payload);
  const grants = recordOf(raw.grants);
  // The details answer names the owner by its fields, not by the list's
  // `owner` object. Without that object, say what those fields say — the
  // viewer's own Resource (is_owner) is "You", not "Another person".
  const owner =
    raw.owner && typeof raw.owner === "object"
      ? summary.owner
      : {
          kind:
            raw.authority_kind === "relay"
              ? "remote"
              : raw.owner_kind === "organization"
                ? "organization"
                : raw.is_owner === true || raw.is_owner === 1
                  ? "personal"
                  : "user",
          display_name: null,
        };
  return {
    ...summary,
    owner,
    revision:
      typeof raw.revision === "number" && Number.isFinite(raw.revision)
        ? raw.revision
        : null,
    can_edit_description: booleanOf(raw.can_edit_description),
    has_schema_description: booleanOf(raw.has_schema_description),
    connected_apps: arrayOf(raw.connected_apps)
      .map(parseConnectedApp)
      .filter((entry): entry is ConnectedApp => entry !== null)
      .sort(byWhatTheAppDoes),
    hidden_connected_apps: numberOr(raw.hidden_connected_apps),
    grants: {
      items: arrayOf(grants.items)
        .map(parseGrant)
        .filter((entry): entry is DataResourceGrant => entry !== null),
      hidden_count: numberOr(grants.hidden_count),
    },
    // An older API does not send this yet. Every action is then offered as
    // false: a control is not an authorization check, and inventing permission
    // from a missing field is exactly how a dangerous button appears.
    viewer_can: parseViewerCan(raw.viewer_can),
  };
}

/** The query one page of the directory is asked with. */
export function dataResourcesQuery(options: {
  view: DataOwnerView;
  q?: string;
  protocol?: string;
  sort: DataSort;
  after?: string;
  limit?: number;
}): string {
  const params = new URLSearchParams();
  params.set("limit", String(options.limit ?? DATA_RESOURCES_PAGE_SIZE));
  params.set("owner", options.view);
  const q = options.q?.trim();
  if (q) params.set("q", q);
  if (options.protocol) params.set("protocol", options.protocol);
  params.set("sort", options.sort);
  if (options.after) params.set("after", options.after);
  return DATA_RESOURCES_PATH + "?" + params.toString();
}

/** One page of the Resources this person may see, or the API's refusal. */
export async function listDataResources(
  options: {
    view: DataOwnerView;
    q?: string;
    protocol?: string;
    sort: DataSort;
    after?: string;
    limit?: number;
  },
  request: RequestOptions = {},
): Promise<DataResourcePage> {
  const payload = await selfhostRequest<unknown>(dataResourcesQuery(options), request);
  const body = recordOf(payload);
  return {
    resources: arrayOf(body.resources)
      .map(parseResourceSummary)
      .filter((entry): entry is DataResourceSummary => entry !== null),
    next_cursor: textOf(body.next_cursor),
  };
}

/** The details screen's answer, or null for a body this build cannot draw. */
export async function loadResourceDetails(
  resourceId: string,
  request: RequestOptions = {},
): Promise<DataResourceDetails | null> {
  const payload = await selfhostRequest<unknown>(
    `${DATA_RESOURCES_PATH}/${encodeURIComponent(resourceId)}/details`,
    request,
  );
  return parseResourceDetails(payload);
}

/**
 * The head document, or null when the response carries none.
 *
 * The caller only requests this when the details said the viewer may read it;
 * the server enforces the same rule, and this function is never the guard.
 */
export async function loadResourceDocument(
  resourceId: string,
  request: RequestOptions = {},
): Promise<DataResourceDocument | null> {
  const payload = await selfhostRequest<unknown>(
    `${DATA_RESOURCES_PATH}/${encodeURIComponent(resourceId)}`,
    request,
  );
  const raw = recordOf(payload);
  if (!Object.prototype.hasOwnProperty.call(raw, "document")) return null;
  return {
    document: raw.document,
    protocol: textOf(raw.protocol),
    revision:
      typeof raw.revision === "number" && Number.isFinite(raw.revision)
        ? raw.revision
        : null,
    byte_size:
      typeof raw.byte_size === "number" && Number.isFinite(raw.byte_size)
        ? raw.byte_size
        : null,
  };
}

/** Rename the Resource, conditional on the access epoch the screen shows. */
export async function renameDataResource(
  resourceId: string,
  displayName: string,
  expectedEpoch: number,
  request: RequestOptions = {},
): Promise<DataResourceDetails | null> {
  const payload = await selfhostRequest<unknown>(
    `${DATA_RESOURCES_PATH}/${encodeURIComponent(resourceId)}`,
    {
      ...request,
      method: "PATCH",
      body: { display_name: displayName, expected_epoch: expectedEpoch },
    },
  );
  return parseResourceDetails(payload);
}

/**
 * Delete the Resource.
 *
 * \`confirmed_bindings\` is the number of connections the person was shown and
 * accepted losing; the API refuses when that no longer matches, so a
 * connection made in another tab cannot be deleted silently.
 */
export async function deleteDataResource(
  resourceId: string,
  expectedEpoch: number,
  confirmedBindings: number,
  request: RequestOptions = {},
): Promise<void> {
  await selfhostRequest(
    `${DATA_RESOURCES_PATH}/${encodeURIComponent(resourceId)}`,
    {
      ...request,
      method: "DELETE",
      body: {
        expected_epoch: expectedEpoch,
        confirmed_bindings: confirmedBindings,
      },
    },
  );
}

/**
 * Revoke one grant.
 *
 * Organization grants live in their own collection, so the route follows the
 * subject rather than assuming every grant is a person's or an app's.
 */
export async function revokeDataResourceGrant(
  resourceId: string,
  grant: DataResourceGrant,
  expectedEpoch: number,
  request: RequestOptions = {},
): Promise<void> {
  const base =
    DATA_RESOURCES_PATH + "/" + encodeURIComponent(resourceId);
  const path =
    grant.subject_kind === "organization"
      ? `${base}/organization-grants/${encodeURIComponent(grant.grant_id)}`
      : `${base}/grants/${encodeURIComponent(grant.grant_id)}`;
  await selfhostRequest(path, {
    ...request,
    method: "DELETE",
    body: { expected_epoch: expectedEpoch },
  });
}

/** Download the Resource's zip export through the browser's own download action. */
export async function downloadDataResource(
  resourceId: string,
  request: RequestOptions = {},
): Promise<void> {
  const doFetch = request.fetch ?? fetch;
  const response = await doFetch(
    `${DATA_RESOURCES_PATH}/${encodeURIComponent(resourceId)}/export`,
    { credentials: "same-origin", cache: "no-store", signal: request.signal },
  );
  if (!response.ok) {
    throw new SelfhostApiError("data_export_failed", response.status);
  }
  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = "data-resource.zip";
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** The API's own 404: the Resource is gone or the viewer may not see it. */
export function isDataResourceNotFound(cause: unknown): boolean {
  return cause instanceof SelfhostApiError && cause.status === 404;
}

/** The API's conflict: the epoch or connection count moved under the screen. */
export function isDataResourceConflict(cause: unknown): boolean {
  return cause instanceof SelfhostApiError && cause.status === 409;
}

/* ── The folder Explorer ──────────────────────────────────────────────────
 *
 * One route family, `/v1/data-explorer`, carries the folder hierarchy that
 * organizes the same DataResources. It never moves a Resource between owners
 * and never changes a Binding or a Grant: a folder is where a Resource is
 * found, not who may read it.
 */

/** The Explorer's collection. Also the prefix of every route below. */
export const DATA_EXPLORER_PATH = "/v1/data-explorer";

/** Which owner scope a root belongs to: a person, an organization or "shared". */
export type ExplorerRootKind = "user" | "organization" | "shared";

/** One root: a person's data, one organization's data, or what was shared. */
export interface ExplorerRoot {
  /** The API's scope identifier: `user:<id>`, `organization:<id>` or `shared`. */
  scope: string;
  /** "user" | "organization" | "shared", or a newer kind this build treats as an owner. */
  kind: string;
  /** The person's display name, an organization's name, or "Shared data". */
  name: string | null;
  can_manage: boolean;
}

/** One folder of one scope, as the tree needs it. */
export interface ExplorerFolder {
  folder_id: string;
  parent_id: string | null;
  name: string;
  updated_at: string | null;
}

/** One step of the path from a scope's root down to a folder. */
export interface ExplorerFolderPathEntry {
  folder_id: string;
  name: string;
}

/** One location's contents, with the folder operations the viewer may do. */
export interface ExplorerContents {
  scope: string;
  /** The folder whose contents these are, or null at the root. */
  folder: string | null;
  /** The path from the root down to `folder`, empty at the root. */
  path: ExplorerFolderPathEntry[];
  can_manage: boolean;
  folders: ExplorerFolder[];
  resources: DataResourceSummary[];
  next_cursor: string | null;
}

/** A folder a search found, with the scope and path that place it. */
export interface ExplorerSearchFolder extends ExplorerFolder {
  scope: string;
  path: ExplorerFolderPathEntry[];
}

/** A Resource a search found, with the scope and path that place it. */
export interface ExplorerSearchResource {
  scope: string;
  path: ExplorerFolderPathEntry[];
  resource: DataResourceSummary;
}

export interface ExplorerSearchResults {
  folders: ExplorerSearchFolder[];
  resources: ExplorerSearchResource[];
}

/** One app the viewer may open the Resource in. */
export interface ExplorerAppCandidate {
  instance_id: string;
  display_name: string | null;
  icon_color: string | null;
  icon_glyph: string | null;
  icon_image_path: string | null;
  listing_icon_url: string | null;
  /** Whether this app already uses the Resource through a Binding. */
  connected: boolean;
  /** False when the app is listed but this person may not open it. */
  can_use: boolean;
}

/** The apps that can open one Resource, and the person's default one. */
export interface ExplorerResourceApps {
  default_instance_id: string | null;
  candidates: ExplorerAppCandidate[];
}

/** What deleting a folder did: the subtree, and the Resources moved to its parent. */
export interface ExplorerFolderDeletion {
  deleted_folders: number;
  moved_resources: number;
  /** The parent the Resources moved to, or null for the scope's root. */
  moved_to: string | null;
}

/** The optional account of what a Resource's data means, when one was written. */
export interface ResourceDescription {
  resource_id: string;
  description: string | null;
  description_version: number;
  updated_at: string | null;
}

function parseExplorerPathEntry(value: unknown): ExplorerFolderPathEntry | null {
  const raw = recordOf(value);
  const folderId = textOf(raw.folder_id);
  if (!folderId) return null;
  return { folder_id: folderId, name: textOf(raw.name) ?? "" };
}

function parseExplorerPath(value: unknown): ExplorerFolderPathEntry[] {
  return arrayOf(value)
    .map(parseExplorerPathEntry)
    .filter((entry): entry is ExplorerFolderPathEntry => entry !== null);
}

/** One root, or null when the response does not scope it. */
export function parseExplorerRoot(value: unknown): ExplorerRoot | null {
  const raw = recordOf(value);
  const scope = textOf(raw.scope);
  if (!scope) return null;
  return {
    scope,
    kind: textOf(raw.kind) ?? "",
    name: textOf(raw.name),
    can_manage: booleanOf(raw.can_manage),
  };
}

/** One folder, or null when the response does not name one. */
export function parseExplorerFolder(value: unknown): ExplorerFolder | null {
  const raw = recordOf(value);
  const folderId = textOf(raw.folder_id);
  if (!folderId) return null;
  return {
    folder_id: folderId,
    parent_id: textOf(raw.parent_id),
    name: textOf(raw.name) ?? "",
    updated_at: textOf(raw.updated_at),
  };
}

/** One location's answer; a body without a scope still draws what it lists. */
export function parseExplorerContents(value: unknown): ExplorerContents | null {
  const raw = recordOf(value);
  const scope = textOf(raw.scope);
  if (!scope) return null;
  return {
    scope,
    // The API names the current folder as `{ folder_id, name }`; a bare id is
    // read the same way.
    folder: textOf(raw.folder) ?? textOf(recordOf(raw.folder).folder_id),
    path: parseExplorerPath(raw.path),
    can_manage: booleanOf(raw.can_manage),
    folders: arrayOf(raw.folders)
      .map(parseExplorerFolder)
      .filter((entry): entry is ExplorerFolder => entry !== null),
    resources: arrayOf(raw.resources)
      .map(parseResourceSummary)
      .filter((entry): entry is DataResourceSummary => entry !== null),
    next_cursor: textOf(raw.next_cursor),
  };
}

function parseSearchFolder(value: unknown): ExplorerSearchFolder | null {
  const folder = parseExplorerFolder(value);
  if (!folder) return null;
  const raw = recordOf(value);
  return {
    ...folder,
    scope: textOf(raw.scope) ?? "",
    path: parseExplorerPath(raw.path),
  };
}

function parseSearchResource(value: unknown): ExplorerSearchResource | null {
  const raw = recordOf(value);
  // The item is the list row with `scope` and `path` added; a newer API may
  // nest the row under `resource`, and both place it the same way.
  const resource = parseResourceSummary(
    raw.resource && typeof raw.resource === "object" ? raw.resource : raw,
  );
  if (!resource) return null;
  return {
    scope: textOf(raw.scope) ?? "",
    path: parseExplorerPath(raw.path),
    resource,
  };
}

/** The folders and Resources a search found. */
export function parseExplorerSearch(value: unknown): ExplorerSearchResults {
  const raw = recordOf(value);
  return {
    folders: arrayOf(raw.folders)
      .map(parseSearchFolder)
      .filter((entry): entry is ExplorerSearchFolder => entry !== null),
    resources: arrayOf(raw.resources)
      .map(parseSearchResource)
      .filter((entry): entry is ExplorerSearchResource => entry !== null),
  };
}

/** One candidate app, or null when it names no Instance. */
export function parseExplorerAppCandidate(value: unknown): ExplorerAppCandidate | null {
  const raw = recordOf(value);
  const instanceId = textOf(raw.instance_id);
  if (!instanceId) return null;
  return {
    instance_id: instanceId,
    display_name: textOf(raw.display_name),
    icon_color: textOf(raw.icon_color),
    icon_glyph: textOf(raw.icon_glyph),
    icon_image_path: textOf(raw.icon_image_path),
    listing_icon_url: textOf(raw.listing_icon_url),
    connected: booleanOf(raw.connected),
    // A candidate the API lists without saying otherwise is one the person can
    // open; only an explicit false makes it unavailable.
    can_use: raw.can_use !== false,
  };
}

/** The apps that can open one Resource; null when the answer names none. */
export function parseExplorerResourceApps(value: unknown): ExplorerResourceApps | null {
  const raw = recordOf(value);
  if (!Object.prototype.hasOwnProperty.call(raw, "candidates")) return null;
  return {
    default_instance_id: textOf(raw.default_instance_id),
    candidates: arrayOf(raw.candidates)
      .map(parseExplorerAppCandidate)
      .filter((entry): entry is ExplorerAppCandidate => entry !== null),
  };
}

/** What a folder deletion did; a body with neither count still counts as zero. */
export function parseExplorerFolderDeletion(value: unknown): ExplorerFolderDeletion {
  const raw = recordOf(value);
  return {
    deleted_folders: numberOr(raw.deleted_folders),
    moved_resources: numberOr(raw.moved_resources),
    moved_to: textOf(raw.moved_to),
  };
}

/** The optional description of a Resource's data, or null for an empty answer. */
export function parseResourceDescription(value: unknown): ResourceDescription | null {
  const raw = recordOf(value);
  const resourceId = textOf(raw.resource_id);
  if (!resourceId) return null;
  return {
    resource_id: resourceId,
    description: textOf(raw.description),
    description_version: numberOr(raw.description_version),
    updated_at: textOf(raw.updated_at),
  };
}

/** The query the folder tree of one scope is asked with. */
export function explorerFoldersQuery(scope: string): string {
  const params = new URLSearchParams();
  params.set("scope", scope);
  return DATA_EXPLORER_PATH + "/folders?" + params.toString();
}

/** The query one page of a folder's contents is asked with. */
export function explorerContentsQuery(options: {
  scope: string;
  folder?: string | null;
  after?: string | null;
  sort: DataSort;
}): string {
  const params = new URLSearchParams();
  params.set("scope", options.scope);
  params.set("sort", options.sort);
  if (options.folder) params.set("folder", options.folder);
  if (options.after) params.set("after", options.after);
  return DATA_EXPLORER_PATH + "/contents?" + params.toString();
}

/** The query a name search is asked with. */
export function explorerSearchQuery(q: string): string {
  const params = new URLSearchParams();
  params.set("q", q);
  return DATA_EXPLORER_PATH + "/search?" + params.toString();
}

/** The roots the person may browse. */
export async function loadExplorerRoots(
  request: RequestOptions = {},
): Promise<ExplorerRoot[]> {
  const payload = await selfhostRequest<unknown>(DATA_EXPLORER_PATH + "/roots", request);
  return arrayOf(recordOf(payload).roots)
    .map(parseExplorerRoot)
    .filter((entry): entry is ExplorerRoot => entry !== null);
}

/** Every folder of one scope, flat; the tree nests them by `parent_id`. */
export async function loadExplorerFolders(
  scope: string,
  request: RequestOptions = {},
): Promise<{ scope: string; can_manage: boolean; folders: ExplorerFolder[] }> {
  const payload = await selfhostRequest<unknown>(explorerFoldersQuery(scope), request);
  const body = recordOf(payload);
  return {
    scope,
    can_manage: booleanOf(body.can_manage),
    folders: arrayOf(body.folders)
      .map(parseExplorerFolder)
      .filter((entry): entry is ExplorerFolder => entry !== null),
  };
}

/** One page of a location, or null for a body this build cannot place. */
export async function loadExplorerContents(
  options: {
    scope: string;
    folder?: string | null;
    after?: string | null;
    sort: DataSort;
  },
  request: RequestOptions = {},
): Promise<ExplorerContents | null> {
  const payload = await selfhostRequest<unknown>(explorerContentsQuery(options), request);
  return parseExplorerContents(payload);
}

/** The folders and Resources whose names match, across every scope the person can read. */
export async function searchExplorer(
  q: string,
  request: RequestOptions = {},
): Promise<ExplorerSearchResults> {
  const payload = await selfhostRequest<unknown>(explorerSearchQuery(q), request);
  return parseExplorerSearch(payload);
}

/** Create a folder under one location (null is the scope's root). */
export async function createExplorerFolder(
  input: { scope: string; parent_id: string | null; name: string },
  request: RequestOptions = {},
): Promise<ExplorerFolder | null> {
  const payload = await selfhostRequest<unknown>(DATA_EXPLORER_PATH + "/folders", {
    ...request,
    method: "POST",
    body: input,
  });
  const raw = recordOf(payload);
  return parseExplorerFolder(
    raw.folder && typeof raw.folder === "object" ? raw.folder : payload,
  );
}

/** Rename and/or move one folder inside its own scope. */
export async function renameExplorerFolder(
  folderId: string,
  input: { name?: string; parent_id?: string | null },
  request: RequestOptions = {},
): Promise<ExplorerFolder | null> {
  const payload = await selfhostRequest<unknown>(
    DATA_EXPLORER_PATH + "/folders/" + encodeURIComponent(folderId),
    { ...request, method: "PATCH", body: input },
  );
  const raw = recordOf(payload);
  return parseExplorerFolder(
    raw.folder && typeof raw.folder === "object" ? raw.folder : payload,
  );
}

/** Delete a folder and its subtree; the Resources move to its parent, not away. */
export async function deleteExplorerFolder(
  folderId: string,
  request: RequestOptions = {},
): Promise<ExplorerFolderDeletion> {
  const payload = await selfhostRequest<unknown>(
    DATA_EXPLORER_PATH + "/folders/" + encodeURIComponent(folderId),
    { ...request, method: "DELETE" },
  );
  return parseExplorerFolderDeletion(payload);
}

/** Put a Resource in a folder, or back at its scope's root (null). */
export async function putExplorerPlacement(
  resourceId: string,
  folderId: string | null,
  request: RequestOptions = {},
): Promise<void> {
  await selfhostRequest(
    DATA_EXPLORER_PATH + "/placements/" + encodeURIComponent(resourceId),
    { ...request, method: "PUT", body: { folder_id: folderId } },
  );
}

/** The apps that can open one Resource, or null for an answer this build cannot read. */
export async function loadResourceApps(
  resourceId: string,
  request: RequestOptions = {},
): Promise<ExplorerResourceApps | null> {
  const payload = await selfhostRequest<unknown>(
    DATA_EXPLORER_PATH + "/resources/" + encodeURIComponent(resourceId) + "/apps",
    request,
  );
  return parseExplorerResourceApps(payload);
}

/** Set or clear (null) this person's default app for one Resource. */
export async function putResourceDefaultApp(
  resourceId: string,
  instanceId: string | null,
  request: RequestOptions = {},
): Promise<void> {
  await selfhostRequest(
    DATA_EXPLORER_PATH + "/resources/" + encodeURIComponent(resourceId) + "/default-app",
    { ...request, method: "PUT", body: { instance_id: instanceId } },
  );
}

/**
 * The optional description of a Resource's data, or null when none is written.
 *
 * It lives on the DataResource routes, not on the Explorer's, because it
 * describes the data rather than where the data is filed.
 */
export async function loadResourceDescription(
  resourceId: string,
  request: RequestOptions = {},
): Promise<ResourceDescription | null> {
  const payload = await selfhostRequest<unknown>(
    `${DATA_RESOURCES_PATH}/${encodeURIComponent(resourceId)}/description`,
    request,
  );
  return parseResourceDescription(payload);
}
