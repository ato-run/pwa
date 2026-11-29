/**
 * Workspace references and shared layout.
 *
 * The server stores only labels, references and an order — never app data or
 * credentials (the request schema is strict). This client reads the caller's
 * first workspace; a member of no organization simply gets an empty list and
 * the Workspace page keeps its built-in defaults.
 */
import { accountApiBase, withConnectionAuth } from "../app/connection";

export type WorkspaceEntryKind = "app" | "external" | "operations";

export interface WorkspaceEntry {
  id: string;
  kind: WorkspaceEntryKind;
  label: string;
  ref: string;
  position: number;
  /** This person's pin overlay for the shared entry. */
  pinned?: number;
}

export interface WorkspaceSummary {
  id: string;
  name: string;
  organization_id: string;
  updated_at: string;
}

export interface WorkspaceDetail extends WorkspaceSummary {
  entries: WorkspaceEntry[];
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  // withConnectionAuth adds the local-dev bypass header, so merge its headers
  // instead of replacing them.
  const authed = withConnectionAuth(init);
  const headers: Record<string, string> = { "content-type": "application/json" };
  new Headers(authed.headers).forEach((value, key) => {
    headers[key] = value;
  });
  const response = await fetch(accountApiBase() + path, { ...authed, headers });
  const value = await response.json().catch(() => ({}));
  if (!response.ok) {
    const code =
      (value as { error?: string }).error ?? `workspace_http_${response.status}`;
    const error = new Error(code) as Error & { code?: string; status?: number };
    error.code = code;
    error.status = response.status;
    throw error;
  }
  return value as T;
}

export interface WorkspaceAvailability {
  /** The feature flag. Off means Library shows no Workspace tabs at all. */
  enabled: boolean;
  /** Paid account or beta allowlist. Needed to create/edit Workspaces. */
  entitled: boolean;
  can_create: boolean;
  workspaces: Array<WorkspaceSummary & { entitled: boolean }>;
}

/**
 * Flag and entitlement are decided by the API, not by a build constant: the
 * Library only renders tabs when the server says the surface exists and this
 * person (or their organization) may use it.
 */
export async function loadWorkspaceAvailability(): Promise<WorkspaceAvailability> {
  return request<WorkspaceAvailability>("/v1/workspaces/availability");
}

export interface WorkspaceOrganization {
  id: string;
  name: string;
  slug: string | null;
}

/**
 * Organizations the person belongs to. Used only by the paid/beta "create a
 * Workspace" flow; the API re-checks membership and entitlement on creation.
 */
export async function listOrganizations(): Promise<WorkspaceOrganization[]> {
  const value = await request<WorkspaceOrganization[] | { organizations?: WorkspaceOrganization[] }>(
    "/api/auth/organization/list",
  );
  if (Array.isArray(value)) return value;
  return value.organizations ?? [];
}

export interface SpaceMember {
  id: string;
  userId: string;
  role: string;
  name: string | null;
  email: string | null;
  image: string | null;
}

interface RawMember {
  id?: string;
  userId?: string;
  role?: string;
  user?: { id?: string; name?: string | null; email?: string | null; image?: string | null } | null;
}

/**
 * Members of the Space's organization, read from the existing better-auth
 * organization plugin instead of a parallel membership store.
 */
export async function listSpaceMembers(
  organizationId: string,
): Promise<SpaceMember[]> {
  const value = await request<RawMember[] | { members?: RawMember[] }>(
    `/api/auth/organization/list-members?organizationId=${encodeURIComponent(organizationId)}`,
  );
  const rows = Array.isArray(value) ? value : value.members ?? [];
  return rows.map((row) => ({
    id: row.id ?? "",
    userId: row.userId ?? row.user?.id ?? "",
    role: row.role ?? "member",
    name: row.user?.name ?? null,
    email: row.user?.email ?? null,
    image: row.user?.image ?? null,
  }));
}

export interface SpaceInvitation {
  id: string;
  organization_id: string;
  organization_name: string;
  /** The Space the invitation is for; null for pre-Space invitations. */
  space_name?: string | null;
  role: string;
  status: "pending" | "expired";
  expires_at: string;
  created_at: string;
  inviter_name: string | null;
  inviter_email: string | null;
  unread: boolean;
}

export async function listSpaceInvitations(): Promise<{
  invitations: SpaceInvitation[];
  unread_count: number;
}> {
  return request("/v1/spaces/invitations");
}

export async function markSpaceInvitationRead(
  invitationId: string,
): Promise<{ read: boolean }> {
  return request(
    `/v1/spaces/invitations/${encodeURIComponent(invitationId)}/read`,
    { method: "POST" },
  );
}

/**
 * Accepting and declining go through the organization plugin's own endpoints.
 * Nothing here creates a membership by itself: the invitation is what the
 * plugin accepts, and the tab appears because membership now exists.
 */
export async function acceptSpaceInvitation(
  invitationId: string,
): Promise<unknown> {
  return request("/api/auth/organization/accept-invitation", {
    method: "POST",
    body: JSON.stringify({ invitationId }),
  });
}

export async function declineSpaceInvitation(
  invitationId: string,
): Promise<unknown> {
  return request("/api/auth/organization/reject-invitation", {
    method: "POST",
    body: JSON.stringify({ invitationId }),
  });
}

/**
 * Invitation through the Space API: it adds the duplicate/already-member checks
 * the plugin endpoint lacks while writing the same invitation row.
 */
export async function createSpaceInvitation(
  workspaceId: string,
  email: string,
  role: "member" | "admin" = "member",
): Promise<{ invitation: { id: string; email: string; role: string } }> {
  return request(
    `/v1/spaces/${encodeURIComponent(workspaceId)}/invitations`,
    {
      method: "POST",
      body: JSON.stringify({ email: email.trim(), role }),
    },
  );
}

/**
 * Inviting somebody to the Space's organization. The plugin owns the invitation
 * row, expiry and the accept/decline endpoints; this only asks it to send one.
 */
export async function inviteSpaceMember(
  organizationId: string,
  email: string,
  role: "member" | "admin" = "member",
): Promise<unknown> {
  return request("/api/auth/organization/invite-member", {
    method: "POST",
    body: JSON.stringify({ organizationId, email: email.trim(), role }),
  });
}

export interface PendingSpaceInvitation {
  id: string;
  email: string;
  role: string;
  expires_at: string;
  created_at: string;
}

export async function listPendingSpaceInvitations(
  workspaceId: string,
): Promise<{ invitations: PendingSpaceInvitation[] }> {
  return request(
    `/v1/spaces/${encodeURIComponent(workspaceId)}/invitations`,
  );
}

export async function resendSpaceInvitation(
  workspaceId: string,
  invitationId: string,
): Promise<unknown> {
  return request(
    `/v1/spaces/${encodeURIComponent(workspaceId)}/invitations/${encodeURIComponent(invitationId)}/resend`,
    { method: "POST" },
  );
}

export async function renameSpace(
  workspaceId: string,
  name: string,
): Promise<{ workspace_id: string; name: string }> {
  return request(`/v1/workspaces/${encodeURIComponent(workspaceId)}`, {
    method: "PATCH",
    body: JSON.stringify({ name: name.trim() }),
  });
}

export async function deleteSpace(workspaceId: string): Promise<unknown> {
  return request(`/v1/workspaces/${encodeURIComponent(workspaceId)}`, {
    method: "DELETE",
  });
}

export async function addSpaceEntry(
  workspaceId: string,
  entry: {
    kind: "app" | "external" | "operations";
    label: string;
    ref: string;
    position: number;
  },
): Promise<{ entry_id: string }> {
  return request(`/v1/workspaces/${encodeURIComponent(workspaceId)}/entries`, {
    method: "POST",
    body: JSON.stringify(entry),
  });
}

export async function removeSpaceEntry(
  workspaceId: string,
  entryId: string,
): Promise<unknown> {
  return request(
    `/v1/workspaces/${encodeURIComponent(workspaceId)}/entries/${encodeURIComponent(entryId)}`,
    { method: "DELETE" },
  );
}

export async function cancelSpaceInvitation(
  workspaceId: string,
  invitationId: string,
): Promise<unknown> {
  return request(
    `/v1/spaces/${encodeURIComponent(workspaceId)}/invitations/${encodeURIComponent(invitationId)}/cancel`,
    { method: "POST" },
  );
}

export async function removeSpaceMember(
  workspaceId: string,
  memberId: string,
): Promise<unknown> {
  return request(
    `/v1/spaces/${encodeURIComponent(workspaceId)}/members/${encodeURIComponent(memberId)}/remove`,
    { method: "POST" },
  );
}

export async function leaveSpace(workspaceId: string): Promise<unknown> {
  return request(`/v1/spaces/${encodeURIComponent(workspaceId)}/leave`, {
    method: "POST",
  });
}

/** Creating a Workspace is the paid/beta capability; the API enforces it. */
export async function createWorkspace(
  organizationId: string,
  name: string,
): Promise<{ workspace_id: string }> {
  return request("/v1/workspaces", {
    method: "POST",
    body: JSON.stringify({ organization_id: organizationId, name: name.trim() }),
  });
}

export async function listWorkspaces(): Promise<WorkspaceSummary[]> {
  const value = await request<{ workspaces: WorkspaceSummary[] }>("/v1/workspaces");
  return value.workspaces ?? [];
}

export async function readWorkspace(workspaceId: string): Promise<WorkspaceDetail> {
  return request<WorkspaceDetail>(`/v1/workspaces/${encodeURIComponent(workspaceId)}`);
}

export async function setEntryPin(
  workspaceId: string,
  entryId: string,
  pinned: boolean,
): Promise<{ entry_id: string; pinned: boolean }> {
  return request(
    `/v1/workspaces/${encodeURIComponent(workspaceId)}/entries/${encodeURIComponent(entryId)}/pin`,
    { method: pinned ? "PUT" : "DELETE" },
  );
}

/** The first workspace the caller can see, or null when they are in none. */
export async function loadFirstWorkspace(): Promise<WorkspaceDetail | null> {
  const workspaces = await listWorkspaces();
  if (workspaces.length === 0) return null;
  return readWorkspace(workspaces[0].id);
}
