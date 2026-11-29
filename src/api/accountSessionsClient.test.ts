// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  fetchAccountSessions,
  revokeAccountSession,
  AccountSessionsError,
} from "./accountSessionsClient";

afterEach(() => {
  vi.unstubAllGlobals();
});

function stubFetch(status: number, body: unknown) {
  const mock = vi.fn().mockResolvedValue({
    ok: status >= 200 && status < 300,
    status,
    json: () => Promise.resolve(body),
  } as Response);
  vi.stubGlobal("fetch", mock);
  return mock;
}

const SAMPLE_ENTRY = {
  kind: "browser",
  id: "sess_1",
  device_name: "Chrome on macOS",
  ip_address: "203.0.113.4",
  created_at: "2026-07-01T00:00:00.000Z",
  updated_at: "2026-07-10T00:00:00.000Z",
  expires_at: "2026-08-01T00:00:00.000Z",
  revoked_at: null,
  is_current: true,
};

describe("fetchAccountSessions", () => {
  it("normalizes a well-formed sessions list, using credentials: include", async () => {
    const mock = stubFetch(200, {
      sessions: [
        SAMPLE_ENTRY,
        {
          kind: "desktop",
          id: "dev_1",
          device_name: "ato-desktop/0.9.0",
          ip_address: null,
          created_at: "2026-06-01T00:00:00.000Z",
          updated_at: "2026-06-15T00:00:00.000Z",
          expires_at: "2026-09-01T00:00:00.000Z",
          revoked_at: null,
          is_current: false,
        },
      ],
    });

    const entries = await fetchAccountSessions();
    expect(entries).toHaveLength(2);
    expect(entries[0]).toEqual({
      kind: "browser",
      id: "sess_1",
      deviceName: "Chrome on macOS",
      ipAddress: "203.0.113.4",
      createdAt: "2026-07-01T00:00:00.000Z",
      updatedAt: "2026-07-10T00:00:00.000Z",
      expiresAt: "2026-08-01T00:00:00.000Z",
      revokedAt: null,
      isCurrent: true,
    });
    expect(entries[1].kind).toBe("desktop");
    expect(entries[1].isCurrent).toBe(false);

    const [url, init] = mock.mock.calls[0] as [string, RequestInit];
    expect(url).toContain("/v1/account/sessions");
    expect(init.credentials).toBe("include");
  });

  it("drops malformed entries instead of throwing", async () => {
    stubFetch(200, {
      sessions: [SAMPLE_ENTRY, { kind: "browser" /* missing id/timestamps */ }, null, 42],
    });
    const entries = await fetchAccountSessions();
    expect(entries).toHaveLength(1);
    expect(entries[0].id).toBe("sess_1");
  });

  it("returns [] when the sessions field is missing/malformed (not an error)", async () => {
    stubFetch(200, { nope: true });
    expect(await fetchAccountSessions()).toEqual([]);
  });

  it("throws AccountSessionsError on 401 — an empty list must stay distinguishable from a failed fetch", async () => {
    stubFetch(401, { error: "auth_required" });
    await expect(fetchAccountSessions()).rejects.toThrow(AccountSessionsError);
    await expect(fetchAccountSessions()).rejects.toMatchObject({ status: 401 });
  });

  it("throws AccountSessionsError on 500", async () => {
    stubFetch(500, { error: "internal" });
    await expect(fetchAccountSessions()).rejects.toThrow(AccountSessionsError);
  });
});

describe("revokeAccountSession", () => {
  it("POSTs {kind, id} and returns true on success", async () => {
    const mock = stubFetch(200, { success: true });
    const ok = await revokeAccountSession("browser", "sess_1");
    expect(ok).toBe(true);

    const [url, init] = mock.mock.calls[0] as [string, RequestInit];
    expect(url).toContain("/v1/account/sessions/revoke");
    expect(init.method).toBe("POST");
    expect(init.credentials).toBe("include");
    expect(JSON.parse(String(init.body))).toEqual({ kind: "browser", id: "sess_1" });
  });

  it("returns false on 404 (not owned / already gone) instead of throwing", async () => {
    stubFetch(404, { error: "not_found" });
    const ok = await revokeAccountSession("desktop", "dev_9");
    expect(ok).toBe(false);
  });

  it("throws AccountSessionsError on 401/500", async () => {
    stubFetch(401, { error: "auth_required" });
    await expect(revokeAccountSession("browser", "sess_1")).rejects.toThrow(AccountSessionsError);
  });
});
