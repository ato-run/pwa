// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";

import { holdInlineStalePrompt, installChunkLoadRecovery, isChunkLoadError, isStaleBuild, needsStaleBuildNotice, noteChunkLoadFailure, resetStaleBuildForTests, subscribeStaleBuild } from "./staleBuild";

afterEach(() => {
  resetStaleBuildForTests();
  vi.restoreAllMocks();
});

describe("stale build detection", () => {
  it("recognises chunk failures from each engine and nothing else", () => {
    expect(isChunkLoadError(new TypeError("Failed to fetch dynamically imported module: https://ato.run/assets/a.js"))).toBe(true);
    expect(isChunkLoadError(new TypeError("error loading dynamically imported module: https://ato.run/assets/a.js"))).toBe(true);
    expect(isChunkLoadError(new TypeError("Importing a module script failed."))).toBe(true);
    expect(isChunkLoadError(new Error("Unable to preload CSS for /assets/a.css"))).toBe(true);
    expect(isChunkLoadError(new Error("Request failed with 500"))).toBe(false);
    expect(isChunkLoadError(undefined)).toBe(false);
  });

  it("does not call an offline import failure an update", () => {
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    expect(isChunkLoadError(new TypeError("Failed to fetch dynamically imported module: https://ato.run/assets/a.js"))).toBe(false);
  });

  it("flags the build as stale once on vite:preloadError without reloading", () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const listener = vi.fn();
    subscribeStaleBuild(listener);
    installChunkLoadRecovery();
    const event = Object.assign(new Event("vite:preloadError"), { payload: new Error("Unable to preload CSS for /assets/a.css") });
    window.dispatchEvent(event);
    window.dispatchEvent(event);
    expect(isStaleBuild()).toBe(true);
    expect(listener).toHaveBeenCalledTimes(1);
    expect(event.defaultPrevented).toBe(false);
  });

  it("leaves the reload to a view that already offers it", () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    noteChunkLoadFailure(new TypeError("Importing a module script failed."));
    expect(needsStaleBuildNotice()).toBe(true);
    const release = holdInlineStalePrompt();
    expect(needsStaleBuildNotice()).toBe(false);
    release();
    release();
    expect(needsStaleBuildNotice()).toBe(true);
  });
});
