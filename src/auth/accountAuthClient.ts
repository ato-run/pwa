/**
 * Imperative Better Auth 1.7.4 browser client. App owns the account state;
 * passkey and Email OTP flows resolve the cookie session explicitly.
 * The passkey plugin is versioned separately from better-auth/client/plugins.
 */

import { createAuthClient } from "better-auth/client";
import { passkeyClient } from "@better-auth/passkey/client";
import { emailOTPClient } from "better-auth/client/plugins";
import { withConnectionAuth } from "../app/connection/auth";
import { accountApiBase } from "../app/connection/resolveProfile";
import { DEV_BYPASS_HEADER } from "./devBypass";

const ACCOUNT_API_BASE =
  accountApiBase();

/**
 * Resolve `fetch` FRESH on every call (a lexical wrapper, not a captured
 * reference) and normalize its result into a real, always-RESOLVED `Response`.
 *
 * Three independent problems this fixes, all load-bearing for this
 * codebase's existing test suite (the first two) or for correctness (the
 * third):
 *
 * 1. better-auth's client otherwise captures the `fetch` global ONCE, at
 *    `createAuthClient()` call time (`customFetchImpl: fetch` inside its own
 *    `getClientConfig` — verified directly against the installed source;
 *    there is no documented override for this). `accountAuthClient` below is
 *    a singleton created once at module-import time, so that capture would
 *    freeze in whatever `fetch` existed at that moment — breaking any test
 *    that swaps `globalThis.fetch` per-test AFTER the module graph (e.g.
 *    App.tsx) has already been imported once (confirmed this override takes
 *    effect: `fetchOptions` is spread into better-auth's internal
 *    `createFetch()` config AFTER its own hardcoded `customFetchImpl`, so
 *    ours wins).
 *
 * 2. better-auth's client reads every response via `.text()` (never
 *    `.json()` — see @better-fetch/fetch's internals), and for a successful
 *    response also inspects `.headers.get("content-type")`. Many existing
 *    test files across this codebase mock `fetch` with a plain object
 *    literal cast `as Response` (`{ ok, status, json() }`, no `.text()`/
 *    `.headers`) — perfectly adequate for the raw `res.json()` calls this
 *    file's callers used to make directly, but it throws inside
 *    better-auth's client. Normalizing any non-`Response` result into a real
 *    one keeps this swap backward-compatible with that established
 *    convention instead of requiring every such mock, across unrelated
 *    features, to be rewritten.
 *
 * 3. A transport-level failure (offline, DNS failure, a CORS-blocked
 *    preflight) makes the global `fetch()` itself REJECT rather than
 *    resolve with a bad-status `Response`. Neither better-auth's client nor
 *    `@better-fetch/fetch` catches that rejection by default (verified
 *    directly against the installed `@better-fetch/fetch` source — its
 *    `catchAllError` opt-in is the only place that would, and this client
 *    doesn't set it), so it would otherwise propagate uncaught through every
 *    caller in this codebase (`initiateSignIn`, `signInWithPasskey`,
 *    `addPasskey`), which expect client requests to resolve `{ error }`.
 *    Catching the rejection
 *    here and converting it into a real, never-`ok` `Response` (rather than
 *    reaching for `@better-fetch/fetch`'s blunter `catchAllError`, which
 *    would also swallow genuine programmer errors elsewhere in the fetch
 *    pipeline) routes a network failure through the exact same `{ data:
 *    null, error }` path as any other failed request — so every existing
 *    caller's `if (error)` handling, and its existing fallback message
 *    (e.g. "Could not start GitHub sign-in."), already covers it with no
 *    further changes needed.
 *
 * Same "lexical wrapper" pattern (and the same underlying motivation —
 * environment/test compatibility) as libraryClient.ts's default `fetchImpl`;
 * a no-op in production, where `fetch()` always returns a real `Response`.
 */
/**
 * Set the dev-bypass header on any HeadersInit shape better-auth may pass
 * (plain object, Headers instance, or pairs array). Exported for tests.
 */
export function mergeBypassHeader(
  headers: HeadersInit | undefined,
  token: string,
): HeadersInit {
  if (headers instanceof Headers) {
    const next = new Headers(headers);
    next.set(DEV_BYPASS_HEADER, token);
    return next;
  }
  if (Array.isArray(headers)) {
    return [...headers, [DEV_BYPASS_HEADER, token]];
  }
  return { ...(headers as Record<string, string> | undefined), [DEV_BYPASS_HEADER]: token };
}

async function resilientFetch(
  ...args: Parameters<typeof fetch>
): Promise<Response> {
  const [input, init] = args;
  // better-auth adds credentials: "include" while constructing its final
  // Request even when this client's fetchOptions came from a bearer profile.
  // Re-apply the active ConnectionProfile at the actual transport boundary
  // (ato-pwa#312): a Desktop device session keeps its bearer and cannot
  // carry ambient cookies to the loopback Coordinator. The local-dev bypass
  // header rides along inside withConnectionAuth (see devBypass.ts).
  let res: Awaited<ReturnType<typeof fetch>>;
  try {
    res = await fetch(input, withConnectionAuth(init));
  } catch {
    // fetch() rejected instead of resolving — see reason 3 above. 503
    // ("Service Unavailable") is the closest standard status for "the
    // request never reached/returned from the server"; distinct from a
    // real 500 the server itself might return.
    return new Response(null, { status: 503, statusText: "Network request failed" });
  }
  if (res instanceof Response) return res;
  const body =
    typeof (res as { json?: () => unknown }).json === "function"
      ? await (res as { json: () => unknown }).json()
      : null;
  return new Response(body === null || body === undefined ? null : JSON.stringify(body), {
    status: (res as { status?: number }).status ?? 200,
    statusText: (res as { statusText?: string }).statusText ?? "",
  });
}

export const accountAuthClient = createAuthClient({
  baseURL: ACCOUNT_API_BASE,
  fetchOptions: {
    // better-auth's own client normally adds `credentials: "include"` itself
    // when the runtime's `Request` supports it (see getClientConfig's
    // `isCredentialsSupported` check) — set it explicitly too so behavior is
    // identical across every environment this runs in (browsers, and jsdom
    // in tests), matching every other account-auth fetch in this codebase.
    //
    // Spread rather than wrapped: `fetchOptions` is better-auth's own option
    // bag, not a RequestInit, and carries `customFetchImpl`. There are no
    // competing headers here, so spreading the profile's auth is safe.
    ...withConnectionAuth(),
    customFetchImpl: resilientFetch,
  },
  // `emailOTPClient()` is a type-only (`$InferServerPlugin`) client — it adds no
  // runtime code, only the inferred `emailOtp.sendVerificationOtp` /
  // `signIn.emailOtp` method shapes the dynamic-path proxy dispatches to
  // `/api/auth/email-otp/send-verification-otp` and `/api/auth/sign-in/email-otp`
  // (the two endpoints guarded by ato-api's `email_otp_guard.ts`). The extra
  // `turnstile_token` body field the send guard requires is not part of the
  // native better-auth schema; it is passed through as an ordinary extra body
  // field (see src/auth/emailOtp.ts) — better-auth's zod body schema strips
  // unknown keys, and the guard reads it off a request clone before forwarding.
  plugins: [passkeyClient(), emailOTPClient()],
});
