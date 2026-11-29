// @vitest-environment jsdom
//
// parseFragment reads window.location.hash; jsdom provides a writable
// location so each test can set the hash directly.
import { describe, it, expect, afterEach } from "vitest";
import { clearWaitlistIntent, parseFragment } from "./endpoint";

// parseFragment reads window.location.hash, so each test sets it directly.
// The PWA runs in a browser context; vitest's jsdom env provides location.
function setHash(hash: string): void {
  window.location.hash = hash;
}

afterEach(() => {
  window.location.hash = "";
});

describe("parseFragment — route normalization", () => {
  it("bare route (no leading slash) is normalized to /run", () => {
    setHash("route=run&source=community/openlist&pick=1");
    const frag = parseFragment();
    expect(frag.route).toBe("/run");
    expect(frag.source).toBe("community/openlist");
    expect(frag.pick).toBe(true);
  });

  it("slashed route is left unchanged", () => {
    setHash("route=/run&source=community/openlist");
    const frag = parseFragment();
    expect(frag.route).toBe("/run");
  });

  it("nested path route without leading slash is normalized", () => {
    setHash("route=sessions/abc");
    const frag = parseFragment();
    expect(frag.route).toBe("/sessions/abc");
  });

  it("root route '/' stays '/'", () => {
    setHash("route=/");
    const frag = parseFragment();
    expect(frag.route).toBe("/");
  });

  it("empty hash returns empty fragment", () => {
    setHash("");
    const frag = parseFragment();
    expect(frag.route).toBeUndefined();
  });

  it("parses typed Cloud waitlist intent and source", () => {
    setHash("route=%2F&waitlist=cloud&waitlist_source=ato_web");
    const frag = parseFragment();
    expect(frag.waitlist).toBe("cloud");
    expect(frag.waitlist_source).toBe("ato_web");
  });

  it("rejects unknown waitlist values and sources", () => {
    setHash("route=%2F&waitlist=desktop&waitlist_source=unknown");
    const frag = parseFragment();
    expect(frag.waitlist).toBeUndefined();
    expect(frag.waitlist_source).toBeUndefined();
  });

  it("consumes waitlist intent while preserving the route", () => {
    setHash("route=%2F&waitlist=cloud&waitlist_source=ato_web");
    clearWaitlistIntent();
    const params = new URLSearchParams(window.location.hash.slice(1));
    expect(params.get("route")).toBe("/");
    expect(params.has("waitlist")).toBe(false);
    expect(params.has("waitlist_source")).toBe(false);
  });
});
