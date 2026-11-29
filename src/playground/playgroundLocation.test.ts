import { afterEach, describe, expect, it, vi } from "vitest";

import { playgroundCanonicalUrl } from "./playgroundLocation";

describe("playgroundCanonicalUrl", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("returns null when the canonical host is unconfigured", () => {
    vi.stubEnv("VITE_PLAYGROUND_APP_ORIGIN", "");
    expect(playgroundCanonicalUrl()).toBeNull();
  });

  it("normalizes the configured origin to a trailing-slash URL", () => {
    vi.stubEnv(
      "VITE_PLAYGROUND_APP_ORIGIN",
      "https://playground.stg-app.ato.run/",
    );
    expect(playgroundCanonicalUrl()).toBe(
      "https://playground.stg-app.ato.run/",
    );
  });

  it("rejects a non-http scheme rather than making it a link target", () => {
    vi.stubEnv("VITE_PLAYGROUND_APP_ORIGIN", "javascript:alert(1)");
    expect(playgroundCanonicalUrl()).toBeNull();
  });

  it("rejects a non-URL value", () => {
    vi.stubEnv("VITE_PLAYGROUND_APP_ORIGIN", "not-a-url");
    expect(playgroundCanonicalUrl()).toBeNull();
  });
});
