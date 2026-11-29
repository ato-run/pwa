// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

import {
  DEV_BYPASS_HEADER,
  DEV_BYPASS_USER_ID,
  devBypassSession,
} from "./devBypass";

describe("devBypass — token", () => {
  beforeEach(() => {
    vi.resetModules();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("is null when the env var is unset", async () => {
    vi.stubEnv("VITE_DEV_AUTH_BYPASS_TOKEN", "");
    const { devBypassToken } = await import("./devBypass");
    expect(devBypassToken()).toBeNull();
  });

  it("trims whitespace", async () => {
    vi.stubEnv("VITE_DEV_AUTH_BYPASS_TOKEN", "  tok_abc  ");
    const { devBypassToken } = await import("./devBypass");
    expect(devBypassToken()).toBe("tok_abc");
  });
});

describe("devBypass — enabled gate", () => {
  beforeEach(() => {
    vi.resetModules();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("is disabled without a token", async () => {
    vi.stubEnv("VITE_DEV_AUTH_BYPASS_TOKEN", "");
    const { isDevBypassEnabled } = await import("./devBypass");
    expect(isDevBypassEnabled()).toBe(false);
  });

  it("is enabled in dev (vitest) with a token", async () => {
    expect(import.meta.env.DEV).toBe(true);
    vi.stubEnv("VITE_DEV_AUTH_BYPASS_TOKEN", "per-run-token");
    const { isDevBypassEnabled } = await import("./devBypass");
    expect(isDevBypassEnabled()).toBe(true);
  });

  it("is disabled when DEV is false even with a token (production builds)", async () => {
    vi.stubEnv("VITE_DEV_AUTH_BYPASS_TOKEN", "per-run-token");
    vi.stubEnv("DEV", false);
    const { isDevBypassEnabled } = await import("./devBypass");
    expect(isDevBypassEnabled()).toBe(false);
  });
});

describe("devBypass — scratch session", () => {
  it("matches the API's dev identity", () => {
    const session = devBypassSession();
    expect(session.user.id).toBe(DEV_BYPASS_USER_ID);
    expect(session.user.email).toBeTruthy();
    expect(Date.parse(session.expiresAt ?? "")).toBeGreaterThan(Date.now());
  });
});

describe("fetchAccountSession — bypass short-circuit", () => {
  beforeEach(() => {
    vi.resetModules();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("resolves the scratch session with NO network call when armed", async () => {
    vi.stubEnv("VITE_DEV_AUTH_BYPASS_TOKEN", "per-run-token");
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    const { fetchAccountSession } = await import("./accountSession");
    const result = await fetchAccountSession();
    expect(result?.user.id).toBe(DEV_BYPASS_USER_ID);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("signOut is a no-op when armed (no network call)", async () => {
    vi.stubEnv("VITE_DEV_AUTH_BYPASS_TOKEN", "per-run-token");
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    const { signOutAccount } = await import("./accountSession");
    await signOutAccount();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("DEV_BYPASS_HEADER", () => {
  it("is the header the dev API gates on", () => {
    expect(DEV_BYPASS_HEADER).toBe("X-Ato-Dev-Bypass");
  });
});
