import { accountApiBase, fetchWithConnectionAuth } from "../app/connection";
export type ManagementScope =
  | "apps:read"
  | "apps:write"
  | "apps:delete"
  | "apps:publish"
  | "instance_access:request"
  | "instance_data:read"
  | "instance_operations:execute";
export const permissionLabels: Record<ManagementScope, string> = {
  "apps:read": "Find apps, view their information and use features allowed by shared app permissions",
  "apps:write": "Create apps and update their source",
  "apps:delete": "Delete apps",
  "apps:publish": "Publish apps to Discover under your account",
  "instance_access:request": "Request changes to shared app permissions",
  "instance_data:read": "Read saved data allowed by shared app permissions",
  "instance_operations:execute": "Run app operations allowed by shared app permissions",
};
export type ConsentRequest = {
  client_name: string;
  redirect_origin: string;
  scopes: ManagementScope[];
  csrf_token: string;
  expires_at: number;
  account_email: string;
};
export type McpConnection = {
  id: string;
  client_name: string;
  scopes: ManagementScope[];
  created_at: number;
  expires_at: number;
  revoked_at: number | null;
};
export class ManagementOAuthError extends Error {
  constructor(public status: number) {
    super("The connection request could not be completed.");
  }
}
export async function request<T>(
  path: string,
  init: RequestInit = {},
): Promise<T> {
  const response = await fetchWithConnectionAuth(
    `${accountApiBase()}${path}`,
    {
      ...init,
      headers: {
        Accept: "application/json",
        ...(init.body ? { "Content-Type": "application/json" } : {}),
        ...init.headers,
      },
    });
  if (!response.ok) throw new ManagementOAuthError(response.status);
  return response.json() as Promise<T>;
}
export const getConsentRequest = (id: string) =>
  request<ConsentRequest>(`/v1/oauth/requests/${encodeURIComponent(id)}`);
export const decideConsent = (
  id: string,
  approve: boolean,
  scopes: ManagementScope[],
  csrf_token: string,
  permission_edits: import("./mcpPermissionsClient").PermissionEdit[] = [],
) =>
  request<{ redirect_url: string }>(
    `/v1/oauth/requests/${encodeURIComponent(id)}`,
    {
      method: "POST",
      body: JSON.stringify({ approve, scopes, csrf_token, permission_edits }),
    },
  );
export const listMcpConnections = (cursor?: string) =>
  request<{ connections: McpConnection[]; next_cursor?: string | null }>(
    "/v1/connections/mcp" +
      (cursor ? "?cursor=" + encodeURIComponent(cursor) : ""),
  );
export const revokeMcpConnection = (id: string) =>
  request<{ status: string }>(`/v1/connections/mcp/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });

export type InstanceConsent = {
  connection_id: string;
  instance_id: string;
  schema_id: string;
  catalog_ref: string;
  operations: {
    id: string;
    title: string;
    state_access: "read" | "read_write";
  }[];
  client_name: string;
  title: string;
  account_email: string;
  csrf_token: string;
};
const instanceConsentPath = (connectionId: string, instanceId: string) =>
  `/v1/connections/mcp/${encodeURIComponent(connectionId)}/instances/${encodeURIComponent(instanceId)}`;
export const getInstanceConsent = (connectionId: string, instanceId: string) =>
  request<InstanceConsent>(instanceConsentPath(connectionId, instanceId));
export const approveInstanceConsent = (
  value: InstanceConsent,
  mode: "observe" | "interact",
  data_read: boolean,
) =>
  request<{ grant: { id: string } }>(
    instanceConsentPath(value.connection_id, value.instance_id),
    {
      method: "POST",
      body: JSON.stringify({
        mode,
        schema_id: value.schema_id,
        catalog_ref: value.catalog_ref,
        data_read,
        csrf_token: value.csrf_token,
      }),
    },
  );
