// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// ---------------------------------------------------------------------------
// Helpers
//
// These mocks stub the GLOBAL `fetch` and let the REAL better-auth client
// (accountAuthClient.ts) run against it — the client is a thin proxy over
// `@better-fetch/fetch`, which reads the response via `.text()` (never
// `.json()`) and needs a real `Headers`-shaped `.headers` accessor, so a
// real `Response` object is used rather than a hand-rolled fake. A body is
// JSON-stringified unless it's null/undefined (matching a 204/empty body —
// the Response constructor rejects any string body on a 204 status).
// ---------------------------------------------------------------------------

function makeResponse(status: number, body: unknown): Response {
  const bodyText =
    body === null || body === undefined ? null : JSON.stringify(body);
  return new Response(bodyText, { status });
}

function makeFetch(status: number, body: unknown): typeof fetch {
  return vi.fn().mockImplementation(async () => makeResponse(status, body));
}

// ---------------------------------------------------------------------------
// fetchAccountSession
// ---------------------------------------------------------------------------

describe("fetchAccountSession", () => {
  const ACCOUNT_BASE = "https://api.ato.run";

  beforeEach(() => {
    // Reset module state between tests so the module-level accountAuthClient
    // singleton (and the `fetch` it captured) is rebuilt fresh each time.
    vi.resetModules();
  });

  afterEach(() => {
    delete (window as { __ATO_CONNECTION__?: unknown }).__ATO_CONNECTION__;
    vi.restoreAllMocks();
  });

  it("returns null on 401", async () => {
    const mockFetch = makeFetch(401, { error: "unauthorized" });
    vi.stubGlobal("fetch", mockFetch);

    const { fetchAccountSession } = await import("./accountSession");
    const result = await fetchAccountSession();
    expect(result).toBeNull();
  });

  it("returns null on 204 (empty body)", async () => {
    const mockFetch = makeFetch(204, null);
    vi.stubGlobal("fetch", mockFetch);

    const { fetchAccountSession } = await import("./accountSession");
    const result = await fetchAccountSession();
    expect(result).toBeNull();
  });

  it("returns null on 200 with a null body (signed-out real get-session shape)", async () => {
    const mockFetch = makeFetch(200, null);
    vi.stubGlobal("fetch", mockFetch);

    const { fetchAccountSession } = await import("./accountSession");
    const result = await fetchAccountSession();
    expect(result).toBeNull();
  });

  it("returns normalised session on 200 with {user: {id, email, name}}", async () => {
    const mockFetch = makeFetch(200, {
      user: { id: "usr_123", email: "test@example.com", name: "Test User" },
      session: { expiresAt: "2026-12-31T00:00:00.000Z" },
    });
    vi.stubGlobal("fetch", mockFetch);

    const { fetchAccountSession } = await import("./accountSession");
    const result = await fetchAccountSession();
    expect(result).not.toBeNull();
    expect(result?.user.id).toBe("usr_123");
    expect(result?.user.email).toBe("test@example.com");
    expect(result?.user.name).toBe("Test User");
    // The client parses ISO-date-shaped strings into real Date objects
    // internally (see accountSession.ts's toIsoString doc comment) —
    // normalizeAccountSessionData must convert it back to a plain string.
    expect(result?.expiresAt).toBe("2026-12-31T00:00:00.000Z");
    expect(typeof result?.expiresAt).toBe("string");
  });

  it("renders a Desktop device session by sending the injected bearer", async () => {
    (window as { __ATO_CONNECTION__?: unknown }).__ATO_CONNECTION__ = {
      kind: "local",
      httpEndpoint: "http://127.0.0.1:51234",
      auth: { kind: "bearer", token: "ato_dev_local_session" },
    };
    const mockFetch = makeFetch(200, {
      user: { id: "usr_local", email: "local@example.com", name: "Local User" },
      session: { expiresAt: "2026-12-31T00:00:00.000Z" },
    });
    vi.stubGlobal("fetch", mockFetch);

    const { fetchAccountSession } = await import("./accountSession");
    const result = await fetchAccountSession();

    expect(result?.user.name).toBe("Local User");
    const [url, init] = (mockFetch as ReturnType<typeof vi.fn>).mock
      .calls[0] as [URL | string, RequestInit];
    expect(String(url)).toContain(
      "http://127.0.0.1:51234/api/auth/get-session",
    );
    expect(new Headers(init.headers).get("Authorization")).toBe(
      "Bearer ato_dev_local_session",
    );
    expect(init.credentials).not.toBe("include");
  });

  it("returns null when response body has no user.id", async () => {
    const mockFetch = makeFetch(200, { user: null });
    vi.stubGlobal("fetch", mockFetch);

    const { fetchAccountSession } = await import("./accountSession");
    const result = await fetchAccountSession();
    expect(result).toBeNull();
  });

  it("throws on 500", async () => {
    const mockFetch = makeFetch(500, { error: "internal" });
    vi.stubGlobal("fetch", mockFetch);

    const { fetchAccountSession } = await import("./accountSession");
    await expect(fetchAccountSession()).rejects.toThrow(
      "Account session fetch failed: 500",
    );
  });

  it("uses credentials: include", async () => {
    const mockFetch = makeFetch(401, {});
    vi.stubGlobal("fetch", mockFetch);

    const { fetchAccountSession } = await import("./accountSession");
    await fetchAccountSession();

    const [url, init] = (mockFetch as ReturnType<typeof vi.fn>).mock
      .calls[0] as [URL | string, RequestInit];
    expect(String(url)).toContain(`${ACCOUNT_BASE}/api/auth/get-session`);
    expect(init.credentials).toBe("include");
    expect(init.method).toBe("GET");
  });

  it("does NOT include Authorization header", async () => {
    const mockFetch = makeFetch(401, {});
    vi.stubGlobal("fetch", mockFetch);

    const { fetchAccountSession } = await import("./accountSession");
    await fetchAccountSession();

    const [, init] = (mockFetch as ReturnType<typeof vi.fn>).mock.calls[0] as [
      URL | string,
      RequestInit,
    ];
    const headers = new Headers(init.headers);
    expect(headers.get("Authorization")).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// normalizeAccountSessionData
// ---------------------------------------------------------------------------

describe("normalizeAccountSessionData", () => {
  afterEach(() => vi.resetModules());

  it("accepts a real Date for expiresAt and converts it to ISO string", async () => {
    const { normalizeAccountSessionData } = await import("./accountSession");
    const result = normalizeAccountSessionData({
      user: { id: "u1" },
      session: { expiresAt: new Date("2026-01-01T00:00:00.000Z") },
    });
    expect(result?.expiresAt).toBe("2026-01-01T00:00:00.000Z");
  });

  it("returns null for null/undefined input", async () => {
    const { normalizeAccountSessionData } = await import("./accountSession");
    expect(normalizeAccountSessionData(null)).toBeNull();
    expect(normalizeAccountSessionData(undefined)).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// signOutAccount
// ---------------------------------------------------------------------------

describe("signOutAccount", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.resetModules();
  });

  it("POSTs to /api/auth/sign-out with credentials: include", async () => {
    const mockFetch = makeFetch(200, { success: true });
    vi.stubGlobal("fetch", mockFetch);

    const { signOutAccount } = await import("./accountSession");
    await signOutAccount();

    expect(mockFetch).toHaveBeenCalledOnce();
    const [url, init] = (mockFetch as ReturnType<typeof vi.fn>).mock
      .calls[0] as [URL | string, RequestInit];
    expect(String(url)).toContain("https://api.ato.run/api/auth/sign-out");
    expect(init.method).toBe("POST");
    expect(init.credentials).toBe("include");
  });

  it("does not throw when the server responds with an error", async () => {
    const mockFetch = makeFetch(500, { error: "internal" });
    vi.stubGlobal("fetch", mockFetch);

    const { signOutAccount } = await import("./accountSession");
    await expect(signOutAccount()).resolves.toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
// sanitizeAccountNext
// ---------------------------------------------------------------------------

describe("sanitizeAccountNext", () => {
  afterEach(() => vi.resetModules());

  it("lifts route + source out of a legacy hash and drops credentials", async () => {
    const { sanitizeAccountNext } = await import("./accountCallback");
    const result = sanitizeAccountNext(
      "#route=/add&source=koh0920%2Fadminer&endpoint=http%3A%2F%2Flocalhost%3A8787&token=secret",
    );
    expect(result).toBe("/add?source=koh0920%2Fadminer");
    expect(result).not.toContain("endpoint");
    expect(result).not.toContain("token");
    expect(result).not.toContain("#");
  });

  it("preserves a route-only hash as a real path", async () => {
    const { sanitizeAccountNext } = await import("./accountCallback");
    expect(sanitizeAccountNext("#route=/settings")).toBe("/settings");
  });

  it("preserves a canonical path + search untouched", async () => {
    const { sanitizeAccountNext } = await import("./accountCallback");
    expect(sanitizeAccountNext("/settings")).toBe("/settings");
    expect(sanitizeAccountNext("/a/hextris?autostart=1")).toBe(
      "/a/hextris?autostart=1",
    );
    expect(sanitizeAccountNext("/studio/capsules/sub_1?step=build")).toBe(
      "/studio/capsules/sub_1?step=build",
    );
  });

  it("falls back to / when the input is empty", async () => {
    const { sanitizeAccountNext } = await import("./accountCallback");
    expect(sanitizeAccountNext("")).toBe("/");
  });

  it("rejects a protocol-relative route and an absolute URL", async () => {
    const { sanitizeAccountNext } = await import("./accountCallback");
    expect(sanitizeAccountNext("#route=//evil.example")).toBe("/");
    expect(sanitizeAccountNext("https://evil.com/settings")).toBe("/");
  });
});

// ---------------------------------------------------------------------------
// initiateSignIn — now a FIRST-PARTY navigation to /sign-in (Email OTP /
// passkey). It no longer issues any provider OAuth request: nothing leaves the
// origin, so there is no network call to assert on any more.
// ---------------------------------------------------------------------------

describe("initiateSignIn", () => {
  function stubLocation(overrides: Record<string, unknown>) {
    const assign = vi.fn();
    Object.defineProperty(window, "location", {
      value: {
        origin: "https://ato.run",
        pathname: "/",
        search: "",
        hash: "",
        href: "https://ato.run/",
        assign,
        ...overrides,
      },
      writable: true,
    });
    return assign;
  }

  afterEach(() => {
    sessionStorage.clear();
    vi.restoreAllMocks();
    vi.resetModules();
  });

  it("stores a sanitized path in sessionStorage[ato_account_next]", async () => {
    stubLocation({ hash: "#route=/settings" });
    const { initiateSignIn } = await import("./accountCallback");
    await initiateSignIn();
    expect(sessionStorage.getItem("ato_account_next")).toBe("/settings");
  });

  it("strips endpoint and token from ato_account_next", async () => {
    stubLocation({
      hash: "#route=/add&source=koh0920%2Fadminer&endpoint=http%3A%2F%2Flocalhost%3A8787&token=hunter2",
    });
    const { initiateSignIn } = await import("./accountCallback");
    await initiateSignIn();

    const stored = sessionStorage.getItem("ato_account_next") ?? "";
    expect(stored).toBe("/add?source=koh0920%2Fadminer");
    expect(stored).not.toContain("endpoint");
    expect(stored).not.toContain("token");
  });

  it("navigates to /sign-in with the sanitized next, and issues NO network request", async () => {
    const assign = stubLocation({ hash: "#route=/settings" });
    const mockFetch = vi.fn();
    vi.stubGlobal("fetch", mockFetch);

    const { initiateSignIn } = await import("./accountCallback");
    const result = await initiateSignIn();

    expect(result.ok).toBe(true);
    expect(mockFetch).not.toHaveBeenCalled();
    expect(assign).toHaveBeenCalledWith(
      `/sign-in?next=${encodeURIComponent("/settings")}`,
    );
  });

  it("never sends the user to a provider origin", async () => {
    const assign = stubLocation({});
    const { initiateSignIn } = await import("./accountCallback");
    await initiateSignIn();
    const target = String(assign.mock.calls[0]?.[0] ?? "");
    expect(target).not.toContain("github");
    expect(target).not.toContain("api.ato.run");
    expect(target.startsWith("/sign-in")).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// buildAtoSignInUrl — the FIRST-PARTY sign-in URL builder used by AppPage.tsx's
// popup-based session-continuation flow. Must keep returning a literal
// navigable URL (the popup navigates to it), and must stay same-origin: the
// popup signs in with Email OTP / passkey, never a provider round-trip.
// ---------------------------------------------------------------------------

describe("buildAtoSignInUrl", () => {
  afterEach(() => vi.resetModules());

  it("builds a same-origin /sign-in URL carrying the callback as next + hash", async () => {
    const { buildAtoSignInUrl } = await import("./accountCallback");
    const url = buildAtoSignInUrl(
      `${window.location.origin}/auth/callback#continuation_channel=abc&continuation_option=sign_in`,
    );
    expect(url).toBe(
      `${window.location.origin}/sign-in?next=` +
        encodeURIComponent("/auth/callback") +
        "#continuation_channel=abc&continuation_option=sign_in",
    );
  });

  it("never points off-origin", async () => {
    const { buildAtoSignInUrl } = await import("./accountCallback");
    expect(buildAtoSignInUrl("https://evil.example/auth/callback")).toBe(
      `${window.location.origin}/sign-in?next=${encodeURIComponent("/auth/callback")}`,
    );
  });
});

// ---------------------------------------------------------------------------
// consumeAccountNext
// ---------------------------------------------------------------------------

describe("consumeAccountNext", () => {
  afterEach(() => {
    sessionStorage.clear();
    vi.resetModules();
  });

  it("returns and removes the stored value", async () => {
    sessionStorage.setItem("ato_account_next", "/sessions");
    const { consumeAccountNext } = await import("./accountCallback");
    const result = consumeAccountNext();
    expect(result).toBe("/sessions");
    expect(sessionStorage.getItem("ato_account_next")).toBeNull();
  });

  it("strips endpoint/token from stored value (defensive re-sanitize)", async () => {
    sessionStorage.setItem(
      "ato_account_next",
      "#route=/add&source=x&endpoint=http%3A%2F%2Fevil&token=secret",
    );
    const { consumeAccountNext } = await import("./accountCallback");
    const result = consumeAccountNext();
    expect(result).toBe("/add?source=x");
    expect(result).not.toContain("endpoint");
    expect(result).not.toContain("token");
  });

  it("falls back to /settings when nothing stored", async () => {
    const { consumeAccountNext } = await import("./accountCallback");
    expect(consumeAccountNext()).toBe("/settings");
  });
});
