// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { signInWithPasskey } from "./passkey";

// Run the installed better-auth + SimpleWebAuthn clients. Only the browser
// authenticator and HTTP boundary are simulated; this is not a hardware E2E.
const session = {
  id: "session-passkey",
  userId: "usr_1",
  expiresAt: "2026-10-01T00:00:00.000Z",
};
const user = { id: "usr_1", email: "a@example.com", name: "A", image: null };
let requests: string[];
let sessionReply: () => Response;
let verifyReply: () => Response;

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

beforeEach(() => {
  requests = [];
  sessionReply = () => json({ session, user });
  // 1.7.4 includes user; session resolution still uses the cookie endpoint.
  verifyReply = () => json({ session, user });
  vi.stubEnv("VITE_DEV_AUTH_BYPASS_TOKEN", "");
  vi.stubGlobal("PublicKeyCredential", class { static isConditionalMediationAvailable = vi.fn().mockResolvedValue(true); });
  vi.stubGlobal("navigator", {
    credentials: {
      get: vi.fn().mockResolvedValue({
        id: "credential-1",
        rawId: new Uint8Array([1]).buffer,
        type: "public-key",
        response: {
          authenticatorData: new Uint8Array([2]).buffer,
          clientDataJSON: new Uint8Array([3]).buffer,
          signature: new Uint8Array([4]).buffer,
          userHandle: null,
        },
        getClientExtensionResults: () => ({}),
      }),
    },
  });
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = new URL(String(input)).pathname;
    requests.push(path);
    expect(init?.credentials).toBe("include");
    if (path.endsWith("/generate-authenticate-options")) {
      expect(init?.method).toBe("GET");
      return json({ challenge: "AQID", rpId: "ato.run", allowCredentials: [{ id: "AQID", type: "public-key" }] });
    }
    if (path.endsWith("/verify-authentication")) return verifyReply();
    if (path.endsWith("/get-session")) return sessionReply();
    throw new Error(`Unexpected auth request: ${path}`);
  }));
});

afterEach(() => {
  document.body.replaceChildren();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("passkey sign-in session resolution through the real SDK", () => {
  it.each([true, false])("resolves the cookie session with user in sign-in response = %s", async (includesUser) => {
    verifyReply = () => json(includesUser ? { session, user } : { session });
    await expect(signInWithPasskey()).resolves.toEqual({
      ok: true,
      value: { user, expiresAt: session.expiresAt },
    });
    expect(requests).toEqual([
      "/api/auth/passkey/generate-authenticate-options",
      "/api/auth/passkey/verify-authentication",
      "/api/auth/get-session",
    ]);
  });

  it.each([200, 401])("does not claim sign-in if the cookie session is absent (%s)", async (status) => {
    sessionReply = () => json(null, status);
    await expect(signInWithPasskey()).resolves.toMatchObject({ ok: false, cancelled: false });
    expect(requests.at(-1)).toBe("/api/auth/get-session");
  });

  it("reports a session-fetch network failure without rejecting", async () => {
    sessionReply = () => { throw new TypeError("Failed to fetch"); };
    await expect(signInWithPasskey()).resolves.toEqual({
      ok: false,
      cancelled: false,
      stage: "session",
      message: "Could not load your session. Try signing in again.",
    });
  });

  it("does not resolve an existing session after the assertion is rejected", async () => {
    verifyReply = () => json({ message: "Authentication failed" }, 400);
    await expect(signInWithPasskey()).resolves.toMatchObject({ ok: false, cancelled: false });
    expect(requests).not.toContain("/api/auth/get-session");
  });
});

function mountEligibleInput() {
  const input = document.createElement("input");
  input.type = "email";
  input.autocomplete = "username webauthn";
  document.body.append(input);
}

describe("conditional authentication through Better Auth 1.7.4 and SimpleWebAuthn", () => {
  it("requests conditional mediation, verifies the assertion, then refetches the session", async () => {
    mountEligibleInput();
    await expect(signInWithPasskey({ autoFill: true })).resolves.toEqual({ ok: true, value: { user, expiresAt: session.expiresAt } });
    expect(navigator.credentials.get).toHaveBeenCalledOnce();
    expect(navigator.credentials.get).toHaveBeenCalledWith(expect.objectContaining({
      mediation: "conditional",
      publicKey: expect.objectContaining({ allowCredentials: [], rpId: "ato.run" }),
      signal: expect.any(AbortSignal),
    }));
    expect(requests).toEqual([
      "/api/auth/passkey/generate-authenticate-options",
      "/api/auth/passkey/verify-authentication",
      "/api/auth/get-session",
    ]);
  });

  it("the installed SDK aborts pending conditional mediation when explicit authentication starts", async () => {
    mountEligibleInput();
    let pendingSignal!: AbortSignal;
    vi.mocked(navigator.credentials.get).mockImplementationOnce(options => new Promise((_resolve, reject) => {
      pendingSignal = options!.signal!;
      pendingSignal.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")));
    }));
    const pending = signInWithPasskey({ autoFill: true });
    await vi.waitFor(() => expect(pendingSignal).toBeDefined());
    await expect(signInWithPasskey()).resolves.toMatchObject({ ok: true });
    await expect(pending).resolves.toMatchObject({ ok: false, cancelled: true });
    expect(pendingSignal.aborted).toBe(true);
    expect(vi.mocked(navigator.credentials.get).mock.calls[1][0]?.mediation).toBeUndefined();
    expect(requests.filter(path => path.endsWith("/verify-authentication"))).toHaveLength(1);
    expect(requests.filter(path => path.endsWith("/get-session"))).toHaveLength(1);
  });

  it("does not refetch a session after conditional cancellation", async () => {
    mountEligibleInput();
    vi.mocked(navigator.credentials.get).mockRejectedValue(new DOMException("Cancelled", "NotAllowedError"));
    await expect(signInWithPasskey({ autoFill: true })).resolves.toMatchObject({ ok: false });
    expect(requests).toEqual(["/api/auth/passkey/generate-authenticate-options"]);
  });
});
