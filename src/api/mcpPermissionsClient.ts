import { request } from "./managementOAuthClient";
export type McpPermissionLevel = "no" | "read" | "write" | "full";
export type McpPermissionSummary = {
  created_at?: string | null;
  instance_id: string;
  title: string;
  access_level: McpPermissionLevel;
  /** Older API versions omit this; omission never enables file access. */
  assets_supported?: boolean;
  saved_data_supported: boolean;
  operations_supported: boolean;
};
export type McpPermission = McpPermissionSummary & {
  presentation?: {
    compute_id: string;
    icon_color: string | null;
    icon_glyph: string | null;
    icon_image_path: string | null;
    listing_icon_url: string | null;
    created_at: string;
  } | null;
  version: number;
  schema_id: string;
  catalog_ref: string | null;
  operations: {
    id: string;
    title: string;
    description: string;
    state_access: "read" | "read_write";
  }[];
};
export type PermissionEdit = {
  instance_id: string;
  access_level: McpPermissionLevel;
  expected_version: number;
  expected_catalog_ref: string | null;
};
export type AccessRequest = {
  request_id: string;
  status: "pending" | "approved" | "denied" | "expired";
  expires_at: number;
  client_name?: string;
  account_email: string;
  csrf_token: string;
  capabilities?: (
    "saved_data.read" | "operations.observe" | "operations.invoke"
  )[];
  permission?: McpPermission;
  suggested_access_level?: McpPermissionLevel;
};
const base = "/v1/account/mcp-permissions";
export const listMcpPermissions = () =>
  request<{ instances: McpPermissionSummary[] }>(base);
export const getMcpPermission = (id: string) =>
  request<McpPermission>(`${base}/${encodeURIComponent(id)}`);
export const permissionEdit = (
  value: McpPermission,
  level: McpPermissionLevel,
): PermissionEdit => ({
  instance_id: value.instance_id,
  access_level: level,
  expected_version: value.version,
  expected_catalog_ref: value.catalog_ref,
});
export const saveMcpPermission = (
  value: McpPermission,
  level: McpPermissionLevel,
) => {
  const { instance_id, ...body } = permissionEdit(value, level);
  return request(`${base}/${encodeURIComponent(instance_id)}`, {
    method: "PUT",
    body: JSON.stringify(body),
  });
};
const accessPath = (id: string) =>
  `/v1/instance-access/requests/${encodeURIComponent(id)}`;
export const getAccessRequest = (id: string) =>
  request<AccessRequest>(accessPath(id));
export const decideAccessRequest = (
  value: AccessRequest,
  approve: boolean,
  level?: McpPermissionLevel,
) =>
  request<{ status: AccessRequest["status"] }>(accessPath(value.request_id), {
    method: "POST",
    body: JSON.stringify({
      approve,
      csrf_token: value.csrf_token,
      ...(approve && value.permission && level
        ? {
            access_level: level,
            expected_version: value.permission.version,
            expected_catalog_ref: value.permission.catalog_ref,
          }
        : {}),
    }),
  });
