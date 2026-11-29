import { describe, expect, it, vi, afterEach } from "vitest";

import { applyAuth, withConnectionAuth } from "./auth";
import { fetchWithConnectionAuth } from "./authedFetch";

const fetchWithAuthRecovery = vi.hoisted(() => vi.fn());
vi.mock("../../auth/authRecovery", () => ({ fetchWithAuthRecovery }));

describe("applyAuth — cookie profile", () => {
  it("sends the ambient session credential", () => {
    // Byte-for-byte what all 35 clients wrote inline before S3.
    expect(applyAuth({ kind: "cookie" }, { method: "POST" })).toEqual({
      method: "POST",
      credentials: "include",
    });
  });

  it("leaves existing headers untouched", () => {
    const init = applyAuth(
      { kind: "cookie" },
      { headers: { "Content-Type": "application/json" } },
    );
    expect(init.headers).toEqual({ "Content-Type": "application/json" });
  });
});

describe("applyAuth — bearer profile", () => {
  it("sends an Authorization header", () => {
    const init = applyAuth({ kind: "bearer", token: "tok_123" }, { method: "GET" });
    expect(init.method).toBe("GET");
    expect(init.headers).toEqual({ Authorization: "Bearer tok_123" });
  });

  it("does NOT send ambient credentials", () => {
    // A bearer connection is a loopback Coordinator. Sending cookies to it
    // would be useless, and a way for cookie state to leak across realizations.
    const init = applyAuth({ kind: "bearer", token: "tok_123" }, {});
    expect(init.credentials).toBe("omit");
  });

  it("replaces a stale Authorization header case-insensitively", () => {
    // An upstream layer (better-auth) may already have set an Authorization
    // header with different casing; the bearer token is the only one that
    // may reach the Coordinator.
    const init = applyAuth(
      { kind: "bearer", token: "tok_123" },
      { headers: { authorization: "Bearer stale", "X-Trace": "abc" } },
    );
    expect(init.headers).toEqual({
      "X-Trace": "abc",
      Authorization: "Bearer tok_123",
    });
  });

  it("merges into existing plain-object headers rather than replacing them", () => {
    const init = applyAuth(
      { kind: "bearer", token: "tok_123" },
      { headers: { "Content-Type": "application/json" } },
    );
    expect(init.headers).toEqual({
      "Content-Type": "application/json",
      Authorization: "Bearer tok_123",
    });
  });

  it("merges into a Headers instance", () => {
    const headers = new Headers({ "X-Trace": "abc" });
    const init = applyAuth({ kind: "bearer", token: "tok_123" }, { headers });
    expect(init.headers).toEqual({
      "x-trace": "abc",
      Authorization: "Bearer tok_123",
    });
  });

  it("merges into an array of header pairs", () => {
    const init = applyAuth(
      { kind: "bearer", token: "tok_123" },
      { headers: [["X-Trace", "abc"]] },
    );
    expect(init.headers).toEqual({
      "X-Trace": "abc",
      Authorization: "Bearer tok_123",
    });
  });
});

describe("withConnectionAuth", () => {
  it("takes the cookie branch, because no profile reports bearer yet", () => {
    // S3 makes the clients CAPABLE of carrying a bearer credential. Minting one
    // is S6, so every call still resolves to the hosted cookie session.
    expect(withConnectionAuth({ method: "GET" })).toEqual({
      method: "GET",
      credentials: "include",
    });
  });

  it("works with no init at all", () => {
    expect(withConnectionAuth()).toEqual({ credentials: "include" });
  });

  it("never carries the dev-bypass header unless armed", () => {
    // No token stubbed: byte-for-byte the pre-bypass shape.
    expect(withConnectionAuth({ method: "GET" })).toEqual({
      method: "GET",
      credentials: "include",
    });
  });
});

describe("withConnectionAuth — local-dev auth bypass", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("adds X-Ato-Dev-Bypass when armed, preserving cookie auth", () => {
    vi.stubEnv("VITE_DEV_AUTH_BYPASS_TOKEN", "per-run-token");
    expect(
      withConnectionAuth({
        method: "POST",
        headers: { "Content-Type": "application/json" },
      }),
    ).toEqual({
      method: "POST",
      credentials: "include",
      headers: {
        "Content-Type": "application/json",
        "X-Ato-Dev-Bypass": "per-run-token",
      },
    });
  });
});

describe("fetchWithConnectionAuth", () => {
  afterEach(() => {
    vi.clearAllMocks();
  });

  it("sends through connection auth and hands recovery the method", async () => {
    fetchWithAuthRecovery.mockImplementation(
      async (send: () => Promise<Response>) => send(),
    );
    const fetchImpl = vi.fn(async () => new Response("{}", { status: 200 }));
    const res = await fetchWithConnectionAuth(
      "https://api.test/v1/thing",
      { method: "PATCH" },
      fetchImpl,
    );
    expect(res.status).toBe(200);
    expect(fetchWithAuthRecovery).toHaveBeenCalledWith(
      expect.any(Function),
      "PATCH",
    );
    expect(fetchImpl).toHaveBeenCalledWith(
      "https://api.test/v1/thing",
      expect.objectContaining({
        method: "PATCH",
        credentials: "include",
      }),
    );
  });

  it("lets recovery replay the request by re-invoking fetch", async () => {
    // The replay contract is authRecovery's; this proves the send closure it
    // is handed actually re-issues the fetch with fresh connection auth.
    fetchWithAuthRecovery.mockImplementation(
      async (send: () => Promise<Response>) => {
        const first = await send();
        return first.status === 401 ? send() : first;
      },
    );
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(new Response("x", { status: 401 }))
      .mockResolvedValueOnce(new Response("{}", { status: 200 }));
    const res = await fetchWithConnectionAuth(
      "https://api.test/v1/thing",
      { method: "GET" },
      fetchImpl,
    );
    expect(res.status).toBe(200);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });
});
