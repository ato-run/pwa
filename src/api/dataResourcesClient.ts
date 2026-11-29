import { accountApiBase, withConnectionAuth } from "../app/connection";
export type DataAccess = "read" | "read_write";
export interface DataBinding {
  id: string;
  resource_id: string;
  display_name: string | null;
  max_access: DataAccess;
  binding_epoch: number;
}
export interface DataRequirement {
  port_name: string;
  protocol_ref: string;
  scope: "user" | "instance";
  max_access: DataAccess;
  required: boolean;
  /** `operations` means this Port can only invoke the declared operations. */
  scope_mode?: "document" | "operations";
  operations?: string[];
  binding: DataBinding | null;
}
export interface DataRequirements {
  schema_id: string;
  instance_epoch: number;
  ready: boolean;
  personal_slots?: Array<{
    slot: string;
    resource_id: string;
    display_name: string | null;
    access_epoch: number;
    needs_approval: boolean;
  }>;
  requirements: DataRequirement[];
}
/** Where the document lives. Additive; an absent value means hosted. */
export type ResourceAuthorityKind = "hosted" | "relay";
export interface ResourceCandidate {
  resource_id: string;
  display_name: string | null;
  protocol_ref: string;
  access_epoch: number;
  byte_size: number;
  /** `relay` means the document is on a connected computer, not on ato.run. */
  authority_kind?: ResourceAuthorityKind;
}
export class DataApiError extends Error {
  constructor(
    public status: number,
    public code: string,
  ) {
    super(code);
  }
}
export async function dataRequest<T>(
  path: string,
  method = "GET",
  body?: unknown,
): Promise<T> {
  const response = await fetch(
    `${accountApiBase()}/v1/data-resources${path}`,
    withConnectionAuth({
      method,
      cache: "no-store",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    }),
  );
  const json = await response
    .json()
    .catch(() => ({ error: "data_request_failed" }));
  if (!response.ok)
    throw new DataApiError(
      response.status,
      json.error ?? "data_request_failed",
    );
  return json as T;
}
const instancePath = (id: string) => "/instances/" + encodeURIComponent(id);
export const dataResourcesClient = {
  requirements: (id: string) =>
    dataRequest<DataRequirements>(instancePath(id) + "/requirements"),
  candidates: async (id: string, port: string, access: DataAccess) => {
    type Page = {
      schema_id: string;
      port: DataRequirement;
      resources: ResourceCandidate[];
      next_cursor: string | null;
    };
    let result: Page | null = null;
    let cursor: string | null = null;
    do {
      const page: Page = await dataRequest(
        instancePath(id) +
          "/ports/" +
          encodeURIComponent(port) +
          "/candidates?access=" +
          access +
          (cursor ? "&after=" + encodeURIComponent(cursor) : ""),
      );
      if (result && result.schema_id !== page.schema_id)
        throw new DataApiError(409, "data_schema_changed");
      result = result
        ? { ...page, resources: [...result.resources, ...page.resources] }
        : page;
      cursor = page.next_cursor;
    } while (cursor);
    return {
      schema_id: result!.schema_id,
      port: result!.port,
      resources: result!.resources,
    };
  },
  connect: (
    id: string,
    port: string,
    input: {
      resource_id: string;
      schema_id: string;
      access: DataAccess;
      expected_epoch: number;
      audience_confirmation?: "SHARE_WITH_INSTANCE";
    },
  ) =>
    dataRequest<DataRequirements>(
      instancePath(id) + "/ports/" + encodeURIComponent(port) + "/bindings",
      "POST",
      input,
    ),
  disconnect: (id: string, binding: DataBinding) =>
    dataRequest(
      instancePath(id) + "/bindings/" + encodeURIComponent(binding.id),
      "DELETE",
      { binding_epoch: binding.binding_epoch },
    ),
  /**
   * Replace a subject's grant on a Resource. An `operations` list (including
   * an empty one) makes the grant operation-scoped: the subject may only
   * invoke those operations and document read/replace is refused.
   */
  setGrant: (
    resourceId: string,
    input: {
      subject_kind: "user" | "instance";
      subject_id: string;
      can_read: boolean;
      can_write: boolean;
      can_connect: boolean;
      can_manage: boolean;
      expected_epoch: number;
      audience_confirmation?: "SHARE_WITH_INSTANCE";
      operations?: string[];
    },
  ) =>
    dataRequest<unknown>(
      "/" + encodeURIComponent(resourceId) + "/grants",
      "POST",
      input,
    ),
};

export interface ResourceSummary {
  resource_id: string;
  display_name: string | null;
  protocol_ref: string;
  lifecycle: "independent" | "instance_bound";
  owner_kind: "user" | "instance";
  owner_id: string;
  access_epoch: number;
  byte_size: number;
  updated_at: string;
  instance_id: string | null;
  binding_count: number;
  /** Additive; an older API omits it, and a missing value means hosted. */
  authority_kind?: ResourceAuthorityKind;
}
export interface ResourceDetails extends ResourceSummary {
  /** Head revision of the authoritative document (null for non-document backends). */
  revision: number | null;
  generation: number | null;
  can_delete: boolean;
  can_export: boolean;
  /** Manage authority. NOT the same question as `can_delete`, which is about
   *  ownership — a delegated manager may edit the description and not delete. */
  can_edit_description: boolean;
  has_schema_description: boolean;
  schema_description_version: number;
  dependencies: {
    count: number;
    hidden_count: number;
    bindings: Array<{
      id: string;
      instance_id: string;
      display_name: string | null;
      max_access: DataAccess;
      binding_epoch: number;
      created_at: string;
      /** Last successful invoke through this binding, or null when unused. */
      last_used_at: string | null;
      /** `operations` means the app may only invoke the listed operations. */
      scope_kind: "document" | "operations";
      operations: string[];
    }>;
  };
}
export async function listOwnedResources(internal = false) {
  const resources: ResourceSummary[] = [];
  let cursor: string | null = null;
  do {
    const page: { resources: ResourceSummary[]; next_cursor: string | null } =
      await dataRequest(
        "?internal=" +
          internal +
          (cursor ? "&after=" + encodeURIComponent(cursor) : ""),
      );
    resources.push(...page.resources);
    cursor = page.next_cursor;
  } while (cursor);
  return resources;
}
export const getResourceDetails = (id: string) =>
  dataRequest<ResourceDetails>("/" + encodeURIComponent(id) + "/details");
export const deleteOwnedResource = (resource: ResourceDetails) =>
  dataRequest("/" + encodeURIComponent(resource.resource_id), "DELETE", {
    expected_epoch: resource.access_epoch,
    confirmed_bindings: resource.dependencies.count,
  });
export const renameOwnedResource = (resource: ResourceDetails, name: string) =>
  dataRequest<ResourceDetails>(
    "/" + encodeURIComponent(resource.resource_id),
    "PATCH",
    { expected_epoch: resource.access_epoch, display_name: name },
  );
/**
 * Create a Resource the account owns.
 *
 * `document` is the JSON body to start from — `{}` for an empty one, or the
 * contents of a file the person chose to bring in. ato.run does not interpret
 * it, so there is no type to pick and nothing here shapes it.
 */
export const createOwnedResource = (name: string, document: unknown = {}) =>
  dataRequest<{ resource_id: string }>("", "POST", {
    display_name: name,
    document,
  });

/**
 * The optional, human-readable account of what a Resource's JSON means.
 *
 * JSONC text, stored verbatim. It is documentation, not a schema: the server
 * never validates a body against it, and it is never rendered as markup or
 * evaluated. `description_version` is 0 when there is none yet.
 */
export interface ResourceDescription {
  resource_id: string;
  description: string | null;
  description_version: number;
  updated_at: string | null;
}
export const getResourceDescription = (id: string) =>
  dataRequest<ResourceDescription>(
    "/" + encodeURIComponent(id) + "/description",
  );
export const putResourceDescription = (
  id: string,
  description: string | null,
  expectedVersion: number,
) =>
  dataRequest<ResourceDescription>(
    "/" + encodeURIComponent(id) + "/description",
    "PUT",
    { description, expected_version: expectedVersion },
  );
/**
 * Legacy browser-state migration (owner only).
 *
 * `preflight` reports what would move (counts and a canonical digest, never
 * raw values). `prepare` stages a Resource from exactly that board. `cutover`
 * switches authority only while the legacy state and the Resource are both
 * unchanged; the legacy row is kept for rollback.
 */
export interface BrowserStateMigrationPreflight {
  instance_id: string;
  state_revision: number;
  state_digest: string;
  state_byte_size: number;
  found: boolean;
  board: {
    tasks: number;
    subtasks: number;
    archived: number;
    due_dates: number;
    columns: number;
    board_revision: number | null;
  } | null;
  board_digest: string | null;
  warnings: string[];
}
export interface BrowserStateMigrationPrepare {
  migration_id: string;
  resource_id: string;
  status: "prepared" | "cutover";
  board_digest: string;
  state_revision: number;
  revision: number;
  generation: number;
}
export interface BrowserStateMigrationCutover {
  migration_id: string;
  resource_id: string;
  status: "cutover";
  board_digest: string;
  state_revision: number;
  revision: number;
  cutover_at: number;
}
export interface BrowserStateRollback {
  migration_id: string;
  resource_id: string;
  status: "rolled_back";
  board_digest: string;
  state_revision: number;
  revision: number;
  generation: number;
}
export const browserStateMigration = {
  preflight: (instanceId: string) =>
    dataRequest<BrowserStateMigrationPreflight>(
      instancePath(instanceId) + "/migrations/browser-state/preflight",
      "POST",
      {},
    ),
  status: (instanceId: string) =>
    dataRequest<
      | { migration: null }
      | {
          migration_id: string;
          resource_id: string;
          status: "prepared" | "cutover" | "aborted";
          board_digest: string;
          state_revision: number;
          created_at: number;
          updated_at: number;
        }
    >(
      instancePath(instanceId) + "/migrations/browser-state",
    ),
  prepare: (instanceId: string, input: { display_name?: string }) =>
    dataRequest<BrowserStateMigrationPrepare>(
      instancePath(instanceId) + "/migrations/browser-state/prepare",
      "POST",
      input,
    ),
  cutover: (
    instanceId: string,
    input: {
      migration_id: string;
      expected_state_revision: number;
      expected_resource_revision: number;
    },
  ) =>
    dataRequest<BrowserStateMigrationCutover>(
      instancePath(instanceId) + "/migrations/browser-state/cutover",
      "POST",
      input,
    ),
  /**
   * Restore the legacy board as a new revision. When the Resource moved past
   * the cutover, the API refuses until the caller explicitly re-approves.
   */
  rollback: (
    instanceId: string,
    input: { migration_id: string; confirm_divergence?: boolean },
  ) =>
    dataRequest<BrowserStateRollback>(
      instancePath(instanceId) + "/migrations/browser-state/rollback",
      "POST",
      input,
    ),
};
export async function downloadResource(id: string) {
  const response = await fetch(
    `${accountApiBase()}/v1/data-resources/${encodeURIComponent(id)}/export`,
    withConnectionAuth({ cache: "no-store" }),
  );
  if (!response.ok)
    throw new DataApiError(response.status, "data_export_failed");
  const url = URL.createObjectURL(await response.blob()),
    link = document.createElement("a");
  link.href = url;
  link.download = "data-resource.zip";
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const approvePersonalData = (
  instanceId: string,
  slot: string,
  input: { schema_id: string; resource_id: string; expected_epoch: number },
) =>
  dataRequest<DataRequirements>(
    "/instances/" +
      encodeURIComponent(instanceId) +
      "/personal/" +
      encodeURIComponent(slot) +
      "/approve",
    "POST",
    input,
  );
