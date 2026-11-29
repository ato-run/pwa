/**
 * Email-OTP send + verify, wrapping the better-auth 1.3.14 client's inferred
 * `emailOtp.sendVerificationOtp` / `signIn.emailOtp` methods (see
 * accountAuthClient.ts) behind this app's own `{ ok, ... }` result shape — the
 * same convention passkey.ts uses, so the UI layer never touches better-auth's
 * `{ data, error }` union directly.
 *
 * Server contract (ato-api `email_otp_guard.ts` + better-auth native endpoint):
 *   - Send  → POST /api/auth/email-otp/send-verification-otp
 *             body { email, type: "sign-in", turnstile_token }.
 *             `turnstile_token` is NOT part of better-auth's native body schema;
 *             it is an extra body field the guard reads off a request clone
 *             before forwarding (better-auth's zod schema strips unknown keys).
 *             The endpoint is ENUMERATION-SAFE: it returns `{ success: true }`
 *             whether or not the address is registered/invited/authorized — the
 *             real per-email authorization happens server-side inside the
 *             plugin's send callback and never changes the HTTP response. So a
 *             success here means "if that address is allowed to receive a code,
 *             one was sent", never "an account exists".
 *             Non-2xx responses are request-shape failures only (missing/failed
 *             Turnstile 403, rate limit 429, misconfig 503) — none reveal
 *             anything about a specific account. The SELF-HOSTED server adds
 *             one deliberate exception: it answers 404 `{ "error":
 *             "unknown_email" }` when no account uses the address, which
 *             `sendEmailOtp` maps to the `unknown_email` reason below.
 *   - Verify → POST /api/auth/sign-in/email-otp, body { email, otp }. On success
 *             better-auth creates the session cookie (and, for a first-ever
 *             Email-OTP sign-up inside a valid activation context, creates the
 *             account + finalizes the beta grant via its own database hooks).
 */

import { fetchAccountSession } from "./accountSession";
import { normalizeEmailForOtp } from "./emailNormalize";
import type { AccountSession } from "./accountTypes";

export type EmailOtpSendReason =
  | "turnstile"
  | "rate_limited"
  | "unknown_email"
  | "unavailable"
  | "unknown";

export type EmailOtpSendResult =
  | { ok: true }
  | { ok: false; reason: EmailOtpSendReason; message: string };

export type EmailOtpVerifyReason =
  | "invalid"
  | "expired"
  | "too_many_attempts"
  | "rate_limited"
  | "unknown";

export type EmailOtpVerifyResult =
  | { ok: true; session: AccountSession }
  | { ok: false; reason: EmailOtpVerifyReason; message: string };

/** Read `error.status` off better-auth's `{ data, error }` error union without
 *  fighting the union's shape (mirrors passkey.ts's `"code" in error` idiom). */
function statusOf(error: unknown): number {
  if (error && typeof error === "object" && "status" in error) {
    const status = (error as { status?: unknown }).status;
    if (typeof status === "number") return status;
  }
  return 0;
}

function messageOf(error: unknown): string {
  if (error && typeof error === "object" && "message" in error) {
    const message = (error as { message?: unknown }).message;
    if (typeof message === "string") return message;
  }
  return "";
}

function codeOf(error: unknown): string {
  if (error && typeof error === "object" && "code" in error) {
    const code = (error as { code?: unknown }).code;
    if (typeof code === "string") return code;
  }
  return "";
}

/**
 * The body's own machine code. better-auth's bodies carry `{ message, code }`,
 * but the self-hosted OTP endpoint answers `{ "error": "unknown_email" }`;
 * better-fetch spreads the parsed body onto the error object it returns, so
 * that code sits next to `status` here.
 */
function bodyCodeOf(error: unknown): string {
  if (error && typeof error === "object" && "error" in error) {
    const code = (error as { error?: unknown }).error;
    if (typeof code === "string") return code;
  }
  return "";
}

/**
 * Request an OTP for `email`. `turnstileToken` MUST be a fresh, single-use
 * Cloudflare Turnstile token solved with the `email_otp_send` action.
 */
export async function sendEmailOtp(params: {
  email: string;
  turnstileToken?: string;
}): Promise<EmailOtpSendResult> {
  // Typed as a variable (not an inline literal) so the extra `turnstile_token`
  // field is accepted structurally — the dynamic-path proxy forwards every
  // non-`fetchOptions`/`query` key as a body field (verified against the
  // installed better-auth client source).
  const payload: { email: string; type: "sign-in"; turnstile_token?: string } = {
    email: normalizeEmailForOtp(params.email),
    type: "sign-in",
    ...(params.turnstileToken !== undefined ? { turnstile_token: params.turnstileToken } : {}),
  };
  const { error } = await (await authClient()).emailOtp.sendVerificationOtp(payload);
  if (!error) return { ok: true };

  const status = statusOf(error);
  if (status === 429) {
    return {
      ok: false,
      reason: "rate_limited",
      message:
        "Too many requests. Wait about a minute and try again.",
    };
  }
  if (status === 403) {
    // turnstile_required / turnstile_failed — always retryable with a fresh
    // challenge. Generic copy: never hints at anything about the address.
    return {
      ok: false,
      reason: "turnstile",
      message: "That verification did not go through. Try again.",
    };
  }
  if (status === 503) {
    return {
      ok: false,
      reason: "unavailable",
      message:
        "Email sign-in is unavailable right now. Try again shortly.",
    };
  }
  // No account uses that address. Only the self-hosted server answers this
  // body code (the hosted API stays enumeration-safe); a 404 without it is an
  // ordinary request failure, so the body's code — not the status — decides.
  if (status === 404 && bodyCodeOf(error) === "unknown_email") {
    return {
      ok: false,
      reason: "unknown_email",
      message:
        "No account uses this email address. Check the address and try again.",
    };
  }
  return {
    ok: false,
    reason: "unknown",
    message: "Could not send the code. Try again.",
  };
}

/**
 * Verify the 6-digit `otp` for `email`. On success, re-fetches the
 * authoritative session (with its real `expiresAt`) the same way the OAuth
 * callback does, rather than synthesizing one from the sign-in response's
 * partial `{ token, user }` payload.
 */
export async function verifyEmailOtp(params: {
  email: string;
  otp: string;
}): Promise<EmailOtpVerifyResult> {
  const { error } = await (await authClient()).signIn.emailOtp({
    email: normalizeEmailForOtp(params.email),
    otp: params.otp.trim(),
  });
  if (error) {
    const status = statusOf(error);
    const code = codeOf(error).toUpperCase();
    const message = messageOf(error).toLowerCase();

    if (code === "TOO_MANY_ATTEMPTS" || message.includes("too many") || status === 403) {
      return {
        ok: false,
        reason: "too_many_attempts",
        message:
          "Too many attempts for that code. Request a new one.",
      };
    }
    if (code === "OTP_EXPIRED" || message.includes("expired")) {
      return {
        ok: false,
        reason: "expired",
        message:
          "That code expired. Request a new one.",
      };
    }
    if (status === 429) {
      return {
        ok: false,
        reason: "rate_limited",
        message:
          "Too many requests. Try again shortly.",
      };
    }
    // INVALID_OTP / USER_NOT_FOUND and anything else → one generic "the code
    // didn't work" message. USER_NOT_FOUND is only reachable AFTER a correct
    // code (which is only ever delivered to an authorized inbox), so folding it
    // in here keeps the failure enumeration-safe.
    return {
      ok: false,
      reason: "invalid",
      message: "That code is not right. Check it and try again.",
    };
  }

  const session = await fetchAccountSession();
  if (!session) {
    return {
      ok: false,
      reason: "unknown",
      message:
        "Could not complete sign-in. Try again.",
    };
  }
  return { ok: true, session };
}

/** better-auth loads with the first sign-in action, not with the first screen. */
async function authClient() {
  return (await import("./accountAuthClient")).accountAuthClient;
}
