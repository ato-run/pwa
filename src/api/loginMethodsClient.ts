/**
 * `GET /v1/account/login-methods` — the signed-in user's current ways to
 * sign in (linked social accounts, verified email OTP, passkeys), for the
 * Settings page's Account section.
 *
 * Read-only for now: removing a method (`POST .../unlink`) is step-up-gated
 * (ato-api#266, `unlink_auth_method` purpose) and there is no step-up
 * re-authentication UI in ato-pwa yet, so this client deliberately has no
 * `unlink` function — adding one without a working step-up flow would just
 * produce a button that always fails.
 */


import { accountApiBase, fetchWithConnectionAuth } from "../app/connection";

function apiBase(): string {
  return accountApiBase();
}

export type LoginMethod =
  | { kind: "social_account"; id: string; providerId: string; createdAt: string }
  | { kind: "verified_email_otp"; id: string; email: string; createdAt: string }
  | { kind: "passkey"; id: string; name: string | null; createdAt: string | null };

export class LoginMethodsError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = "LoginMethodsError";
    this.status = status;
  }
}

function normalize(raw: unknown): LoginMethod | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.id !== "string") return null;
  if (r.kind === "social_account" && typeof r.provider_id === "string" && typeof r.created_at === "string") {
    return { kind: "social_account", id: r.id, providerId: r.provider_id, createdAt: r.created_at };
  }
  if (r.kind === "verified_email_otp" && typeof r.email === "string" && typeof r.created_at === "string") {
    return { kind: "verified_email_otp", id: r.id, email: r.email, createdAt: r.created_at };
  }
  if (r.kind === "passkey") {
    return {
      kind: "passkey",
      id: r.id,
      name: typeof r.name === "string" ? r.name : null,
      createdAt: typeof r.created_at === "string" ? r.created_at : null,
    };
  }
  return null;
}

/** Throws LoginMethodsError on any non-2xx (401 included). */
export async function fetchLoginMethods(
  fetchImpl: typeof fetch = (...args) => fetch(...args),
): Promise<LoginMethod[]> {
  const res = await fetchWithConnectionAuth(`${apiBase()}/v1/account/login-methods`, {
    headers: { Accept: "application/json" },
  }, fetchImpl);
  if (!res.ok) {
    throw new LoginMethodsError(`Failed to load login methods: ${res.status}`, res.status);
  }
  const body = (await res.json()) as { methods?: unknown };
  if (!body || !Array.isArray(body.methods)) throw new LoginMethodsError("Invalid login methods response", res.status);
  const out: LoginMethod[] = [];
  for (const item of body.methods) {
    const method = normalize(item);
    if (!method) throw new LoginMethodsError("Invalid login method", res.status);
    out.push(method);
  }
  return out;
}
