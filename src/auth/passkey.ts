/**
 * Passkey sign-in + registration (ato-pwa#16 / ato-api#265 close condition
 * #1 — "a user can sign in with a registered passkey as a first-class
 * option").
 *
 * Both `accountAuthClient.signIn.passkey()` and
 * `accountAuthClient.passkey.addPasskey()` drive a real WebAuthn ceremony
 * (`@simplewebauthn/browser`'s `startAuthentication`/`startRegistration`,
 * called internally by better-auth's passkey client plugin — verified
 * directly against the installed node_modules/better-auth compiled source,
 * not assumed from docs) and NEVER throw: a cancelled/failed ceremony is
 * caught internally and surfaced as `{ data: null, error }`, same as any
 * other better-auth client call. The subsequent session fetch can throw;
 * sign-in converts that failure into the same result shape for the UI.
 */

import { fetchAccountSession } from "./accountSession";
import type { AccountSession } from "./accountTypes";

export type PasskeyResult<T> =
  | { ok: true; value: T }
  | {
      ok: false;
      /** True when the user simply backed out of the native passkey UI —
       *  not a real error, and callers should not show an alarming message
       *  for it (just quietly reset). */
      cancelled: boolean;
      message: string;
      /** HTTP status of the refusal, when the client answered with one. */
      status?: number;
      /** Authentication succeeded, but its authoritative cookie session was unavailable. */
      stage?: "session";
    };

// better-auth/`@simplewebauthn` codes for a user-initiated cancel, across
// both the sign-in and registration ceremonies.
const CANCELLED_CODES = new Set(["AUTH_CANCELLED", "ERROR_CEREMONY_ABORTED"]);

function isCancelled(code: string | undefined): boolean {
  return code !== undefined && CANCELLED_CODES.has(code);
}

/** Sign in with an already-registered passkey. */
export async function signInWithPasskey(options?: { autoFill?: boolean }): Promise<PasskeyResult<AccountSession>> {
  const { error } = await (await authClient()).signIn.passkey(options?.autoFill ? { autoFill: true } : undefined);
  if (error) {
    // better-auth's passkey error shape is a union where only SOME branches
    // carry a `code` field (e.g. a plain network/server error has none, only
    // a WebAuthn-ceremony failure does) — narrow with `in` inline rather than
    // through a shared helper (a helper typed `{ code?: string }` trips
    // TypeScript's weak-type check, since the no-code branch shares no
    // property name with it at all).
    const code = "code" in error ? error.code : undefined;
    return {
      ok: false,
      cancelled: isCancelled(code),
      message: error.message ?? "Passkey sign-in failed.",
    };
  }
  // Resolve the authoritative cookie session, independently of the sign-in
  // response shape. This preserves #377 across SDK/API version skew.
  let session: AccountSession | null;
  try {
    session = await fetchAccountSession();
  } catch {
    return {
      ok: false,
      cancelled: false,
      stage: "session",
      message: "Could not load your session. Try signing in again.",
    };
  }
  if (!session) {
    return { ok: false, cancelled: false, stage: "session", message: "Passkey sign-in did not return a session." };
  }
  return { ok: true, value: session };
}

/** Register a passkey for the signed-in user through the 1.7.4 SDK. */
export async function addPasskey(name?: string): Promise<PasskeyResult<void>> {
  const result = await (await authClient()).passkey.addPasskey(name ? { name } : undefined);
  const { error } = result;
  if (error) {
    const code = "code" in error ? error.code : undefined;
    return {
      ok: false,
      cancelled: isCancelled(code),
      message: error.message ?? "Could not add passkey.",
      status: error.status,
    };
  }
  if (!result.data) {
    return { ok: false, cancelled: false, message: "Could not add passkey." };
  }
  return { ok: true, value: undefined };
}

/** better-auth loads with the first sign-in action, not with the first screen. */
async function authClient() {
  return (await import("./accountAuthClient")).accountAuthClient;
}
