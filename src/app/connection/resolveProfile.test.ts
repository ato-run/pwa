// @vitest-environment jsdom
//
// jsdom because the Desktop shell injects its connection on `window`, and the
// resolver's `typeof window === "undefined"` guard would otherwise make every
// injection test silently exercise the hosted path instead.
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  accountApiBase,
  connectionProfile,
  isConnectionAvailable,
  DEFAULT_ACCOUNT_API_BASE,
} from "./resolveProfile";

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("connectionProfile — hosted resolution", () => {
  it("falls back to the production account API when nothing is configured", () => {
    expect(accountApiBase()).toBe(DEFAULT_ACCOUNT_API_BASE);
    expect(connectionProfile().kind).toBe("hosted");
  });

  it("honours the build-time account API base", () => {
    vi.stubEnv("VITE_ACCOUNT_API_BASE_URL", "https://staging.api.ato.run");
    expect(accountApiBase()).toBe("https://staging.api.ato.run");
  });

  it("strips a trailing slash so callers can always append /v1/...", () => {
    // Clients used to disagree about this: most stripped, some did not. A
    // double slash reaches a different path than the one intended.
    vi.stubEnv("VITE_ACCOUNT_API_BASE_URL", "https://staging.api.ato.run/");
    expect(accountApiBase()).toBe("https://staging.api.ato.run");
  });

  it("preserves a base path — only the trailing slash goes", () => {
    vi.stubEnv("VITE_ACCOUNT_API_BASE_URL", "https://staging.api.ato.run/some/path/");
    expect(accountApiBase()).toBe("https://staging.api.ato.run/some/path");
  });

  it("resolves lazily, so configuration stubbed after import is still seen", () => {
    // Load-time capture would break every existing test that drives the app
    // with vi.stubEnv, and would pin a future injected local profile to
    // whatever was true at import time.
    expect(accountApiBase()).toBe(DEFAULT_ACCOUNT_API_BASE);
    vi.stubEnv("VITE_ACCOUNT_API_BASE_URL", "https://other.example");
    expect(accountApiBase()).toBe("https://other.example");
  });

  it("derives the realtime endpoint from the http endpoint", () => {
    vi.stubEnv("VITE_ACCOUNT_API_BASE_URL", "https://staging.api.ato.run");
    expect(connectionProfile().realtimeEndpoint).toBe("wss://staging.api.ato.run");
  });

  it("derives an insecure realtime endpoint from an insecure http endpoint", () => {
    vi.stubEnv("VITE_ACCOUNT_API_BASE_URL", "http://127.0.0.1:8787");
    expect(connectionProfile().realtimeEndpoint).toBe("ws://127.0.0.1:8787");
  });

  it("reports cookie auth for the hosted realization", () => {
    expect(connectionProfile().auth).toEqual({ kind: "cookie" });
  });

  it("reports the full hosted capability set", () => {
    // Nothing reads capabilities until S7; this pins the hosted answer so a
    // later local realization is a narrowing, not a redefinition.
    expect(connectionProfile().capabilities).toContain("public_feed");
    expect(connectionProfile().capabilities).toContain("billing");
    expect(connectionProfile().capabilities).toContain("browser_adapter");
  });
});

it("pins self-hosted sessions to the current host even with hosted settings or a native bridge", () => {
  vi.stubEnv("VITE_ATO_DISTRIBUTION", "selfhost");
  vi.stubEnv("VITE_ACCOUNT_API_BASE_URL", "https://external.example");
  window.__ATO_CONNECTION__ = { kind: "local", httpEndpoint: "https://external.example", auth: { kind: "bearer", token: "test" } };
  try {
    expect(connectionProfile()).toEqual({
      kind: "selfhost",
      httpEndpoint: location.origin,
      realtimeEndpoint: location.origin.replace(/^http/, "ws"),
      auth: { kind: "cookie" },
      capabilities: [
        "local_library",
        "surface_open_grant",
        "account_passkeys",
        "account_image",
      ],
    });
  } finally {
    delete window.__ATO_CONNECTION__;
  }
});

describe("connectionProfile — Desktop-injected local connection", () => {
  afterEach(() => {
    delete (window as { __ATO_CONNECTION__?: unknown }).__ATO_CONNECTION__;
  });

  function inject(value: unknown) {
    (window as { __ATO_CONNECTION__?: unknown }).__ATO_CONNECTION__ = value;
  }

  it("uses the injected local endpoint over the build-time default", () => {
    inject({ kind: "local", httpEndpoint: "http://127.0.0.1:51234" });
    const profile = connectionProfile();
    expect(profile.kind).toBe("local");
    expect(profile.httpEndpoint).toBe("http://127.0.0.1:51234");
    expect(profile.realtimeEndpoint).toBe("ws://127.0.0.1:51234");
  });

  it("treats a null endpoint as unavailable rather than falling back to hosted", () => {
    // The single most important behaviour here. The Coordinator has not bound a
    // port yet (or failed); requests must fail visibly and locally instead of
    // silently escaping to api.ato.run, which is the one outcome a local
    // realization must never produce.
    inject({ kind: "local", httpEndpoint: null });
    const profile = connectionProfile();
    expect(profile.kind).toBe("local");
    expect(profile.httpEndpoint).toBe("");
    expect(accountApiBase()).toBe("");
    expect(isConnectionAvailable()).toBe(false);
  });

  it("reports an injected local endpoint as available", () => {
    inject({ kind: "local", httpEndpoint: "http://127.0.0.1:51234" });
    expect(isConnectionAvailable()).toBe(true);
  });

  it("reports hosted as available", () => {
    expect(isConnectionAvailable()).toBe(true);
  });

  it("carries an injected bearer credential into the profile", () => {
    inject({
      kind: "local",
      httpEndpoint: "http://127.0.0.1:51234",
      auth: { kind: "bearer", token: "tok_local" },
    });
    expect(connectionProfile().auth).toEqual({ kind: "bearer", token: "tok_local" });
  });

  it("falls back to hosted when the injection is malformed", () => {
    // Validated, not trusted: a half-built profile would fail later at an
    // arbitrary call site instead of here.
    for (const bad of [null, 42, "local", {}, { kind: "hosted" }, { kind: "local", httpEndpoint: 7 }]) {
      inject(bad);
      expect(connectionProfile().kind).toBe("hosted");
    }
  });

  it("strips a trailing slash from an injected endpoint", () => {
    inject({ kind: "local", httpEndpoint: "http://127.0.0.1:51234/" });
    expect(accountApiBase()).toBe("http://127.0.0.1:51234");
  });
});
