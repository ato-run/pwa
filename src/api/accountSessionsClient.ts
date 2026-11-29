/**
 * GET /v1/account/sessions + POST /v1/account/sessions/revoke — ato-api#265's
 * unified `AccountSession` view (RFC #261 §9 option B, PR 285): every place
 * the signed-in user is currently signed in — browser sessions AND CLI/
 * Desktop device credentials — as one list, with a revoke action per row.
 *
 * Field names/shape read directly from the sibling ato-api worktree's
 * src/routes/account_sessions.ts (`serializeEntry`), not guessed:
 *   { kind, id, device_name, ip_address, created_at, updated_at, expires_at,
 *     revoked_at, is_current }
 *
 * Cookie-authenticated (credentials: "include") — same convention as
 * accountSession.ts, since this reads/mutates the caller's own private
 * session list. A fetch failure here THROWS: an empty session list is a
 * meaningful, real state (not a safe default to fall back to), so it must
 * stay distinguishable from "the request failed" — the caller
 * (AccountSessionsList) renders a retry-capable error state instead.
 */


import { accountApiBase, fetchWithConnectionAuth } from "../app/connection";

function apiBase(): string {
  return accountApiBase();
}

export type AccountSessionKind = "browser" | "cli" | "desktop";

export interface AccountSessionEntry {
  kind: AccountSessionKind;
  id: string;
  deviceName: string | null;
  ipAddress: string | null;
  /** ISO 8601 strings — never Date objects (this is a plain fetch, not the
   *  better-auth client, so no date-reviving happens; see accountSession.ts
   *  for that distinction). */
  createdAt: string;
  updatedAt: string;
  expiresAt: string;
  revokedAt: string | null;
  isCurrent: boolean;
}

export class AccountSessionsError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = "AccountSessionsError";
    this.status = status;
  }
}

function normalizeEntry(raw: unknown): AccountSessionEntry | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.id !== "string") return null;
  if (r.kind !== "browser" && r.kind !== "cli" && r.kind !== "desktop") return null;
  if (
    typeof r.created_at !== "string" ||
    typeof r.updated_at !== "string" ||
    typeof r.expires_at !== "string"
  ) {
    return null;
  }
  return {
    kind: r.kind,
    id: r.id,
    deviceName: typeof r.device_name === "string" ? r.device_name : null,
    ipAddress: typeof r.ip_address === "string" ? r.ip_address : null,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    expiresAt: r.expires_at,
    revokedAt: typeof r.revoked_at === "string" ? r.revoked_at : null,
    isCurrent: r.is_current === true,
  };
}

/** Fetch every session/device for the signed-in account. Throws
 *  AccountSessionsError on any non-2xx (401 included). */
export async function fetchAccountSessions(
  fetchImpl: typeof fetch = (...args) => fetch(...args),
): Promise<AccountSessionEntry[]> {
  const res = await fetchWithConnectionAuth(`${apiBase()}/v1/account/sessions`, {
    headers: { Accept: "application/json" },
  }, fetchImpl);
  if (!res.ok) {
    throw new AccountSessionsError(`Failed to load sessions: ${res.status}`, res.status);
  }
  const body = (await res.json()) as { sessions?: unknown };
  if (!Array.isArray(body.sessions)) return [];
  const out: AccountSessionEntry[] = [];
  for (const item of body.sessions) {
    const entry = normalizeEntry(item);
    if (entry) out.push(entry);
  }
  return out;
}

/**
 * Revoke ONE session. Returns `true` on success, `false` on 404 (already
 * gone, or not owned by the caller — the server never distinguishes the two,
 * see account_sessions.ts's own doc comment). Throws AccountSessionsError on
 * any other failure.
 */
export async function revokeAccountSession(
  kind: AccountSessionKind,
  id: string,
  fetchImpl: typeof fetch = (...args) => fetch(...args),
): Promise<boolean> {
  const res = await fetchWithConnectionAuth(`${apiBase()}/v1/account/sessions/revoke`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({ kind, id }),
  }, fetchImpl);
  if (res.status === 404) return false;
  if (!res.ok) {
    throw new AccountSessionsError(`Failed to revoke session: ${res.status}`, res.status);
  }
  return true;
}
