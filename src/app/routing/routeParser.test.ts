// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from "vitest";
import {
  capsuleHubDetailPath,
  parseAppPageRoute,
  parseCapsuleHubRoute,
  parseInstanceAppRoute,
  parseDiscoverAppRoute,
  parseRoute,
  canonicalizeLegacyHashRoute,
} from "./routeParser";

function setUrl(pathAndHash: string) {
  history.replaceState(null, "", pathAndHash);
}

beforeEach(() => {
  setUrl("/");
});

describe("parseRoute", () => {
  it("real path /settings resolves as-is", () => {
    setUrl("/settings");
    expect(parseRoute()).toBe("/settings");
  });

  it("unknown path returns the pathname (not a silent / fallback)", () => {
    setUrl("/unknown/path");
    expect(parseRoute()).toBe("/unknown/path");
  });

  it("legacy hash route resolves to a real path", () => {
    setUrl("/#route=/settings");
    expect(parseRoute()).toBe("/settings");
  });

  it("bare legacy hash route gets a leading slash", () => {
    setUrl("/#route=run");
    expect(parseRoute()).toBe("/run");
  });

  it("rejects a protocol-relative legacy route", () => {
    setUrl("/#route=//evil.example");
    expect(parseRoute()).toBe("/");
  });

  it("hashless /a/<slug> path resolves to the App Page route", () => {
    setUrl("/a/pocketllm");
    expect(parseRoute()).toBe("/a/pocketllm");
  });

  it("a query string on /a/<slug> is stripped from the route", () => {
    setUrl("/a/pocketllm?autostart=1&ref=ato%2Fpocketllm");
    expect(parseRoute()).toBe("/a/pocketllm");
  });

  it("hashless /a/by/<publisher>/<slug> resolves to the App Page route", () => {
    setUrl("/a/by/community/hextris");
    expect(parseRoute()).toBe("/a/by/community/hextris");
  });

  it("a query string on /a/by/<publisher>/<slug> is stripped from the route", () => {
    setUrl("/a/by/community/hextris?autostart=1");
    expect(parseRoute()).toBe("/a/by/community/hextris");
    // …but stays on the URL, where AppPage's autostart effect reads it.
    expect(new URLSearchParams(window.location.search).get("autostart")).toBe(
      "1",
    );
  });

  it("legacy hash route takes precedence over a real path", () => {
    setUrl("/a/pocketllm#route=/settings");
    expect(parseRoute()).toBe("/settings");
  });
});

describe("path parsers", () => {
  it("parseAppPageRoute reads the bare /a/<slug> form", () => {
    expect(parseAppPageRoute("/a/hextris")).toEqual({
      publisher: null,
      slug: "hextris",
    });
  });

  it("reserves /a/cinst_<id> for an embedded Personal App", () => {
    expect(
      parseInstanceAppRoute("/a/cinst_01M2Q7RYR6XGMXC4NZ1NATTV9R"),
    ).toEqual({
      instanceId: "cinst_01M2Q7RYR6XGMXC4NZ1NATTV9R",
    });
    expect(parseInstanceAppRoute("/a/hextris")).toBeNull();
    expect(parseInstanceAppRoute("/a/by/community/cinst_1")).toBeNull();
  });

  it("keeps Discover listing ids distinct from Instance and capsule slugs", () => {
    expect(parseDiscoverAppRoute("/a/discover-portable-memos")).toEqual({
      discoverAppId: "discover-portable-memos",
    });
    expect(
      parseDiscoverAppRoute("/a/cinst_01M2Q7RYR6XGMXC4NZ1NATTV9R"),
    ).toBeNull();
    expect(parseDiscoverAppRoute("/a/memos")).toBeNull();
  });

  it("parseAppPageRoute reads the publisher-scoped /a/by/<publisher>/<slug> form", () => {
    expect(parseAppPageRoute("/a/by/community/hextris")).toEqual({
      publisher: "community",
      slug: "hextris",
    });
  });

  it("parseAppPageRoute decodes both segments and ignores the query", () => {
    expect(parseAppPageRoute("/a/by/ato%20labs/my%20app?autostart=1")).toEqual({
      publisher: "ato labs",
      slug: "my app",
    });
  });

  it("parseAppPageRoute strips trailing slashes", () => {
    expect(parseAppPageRoute("/a/by/community/hextris///")).toEqual({
      publisher: "community",
      slug: "hextris",
    });
  });

  it.each([
    "/a/by/community",
    "/a/by/community/hextris/extra",
    "/a/by/",
    "/a/by//hextris",
    "/a/",
    "/settings",
  ])("parseAppPageRoute rejects %s", (route) => {
    expect(parseAppPageRoute(route)).toBeNull();
  });
});

describe("retired legacy launch URLs are NOT rewritten", () => {
  // /open/* is answered 410 by the Worker before the SPA loads
  // (worker/index.test.ts); if such a path ever reaches the SPA (e.g. dev
  // server without the Worker), the router treats it as an unknown path —
  // no rewrite to /a/<slug>, no autostart minted.
  it("/open/<ref> resolves to its raw pathname with the URL untouched", () => {
    setUrl("/open/ato%2Fpocketllm?session_id=cs_123");
    const before = window.location.href;
    expect(parseRoute()).toBe("/open/ato%2Fpocketllm");
    expect(window.location.href).toBe(before);
  });

  it("?launch=1 is an unknown query param — never rewritten to autostart", () => {
    setUrl("/a/pocketllm?launch=1&origin=share");
    const before = window.location.href;
    expect(parseRoute()).toBe("/a/pocketllm");
    expect(window.location.href).toBe(before);
    const params = new URLSearchParams(window.location.search);
    expect(params.get("launch")).toBe("1");
    expect(params.get("autostart")).toBeNull();
  });
});

describe("legacy billing bookmarks during the Pro waitlist", () => {
  it.each(["/cloud", "/cloud/", "/#route=/cloud"])(
    "routes %s to plans without starting checkout",
    (url) => {
      setUrl(url);
      expect(parseRoute()).toBe("/settings/billing/plans");
    },
  );
  it("preserves old subscription return status without creating a new checkout", () => {
    setUrl("/cloud/return?session_id=cs_test_existing");
    expect(parseRoute()).toBe("/settings/billing/return");
    expect(new URLSearchParams(window.location.search).get("session_id")).toBe(
      "cs_test_existing",
    );
  });
});

describe("canonicalizeLegacyHashRoute — legacy URL migration", () => {
  it("/#route=/settings → /settings", () => {
    setUrl("/#route=/settings");
    canonicalizeLegacyHashRoute();
    expect(window.location.pathname).toBe("/settings");
    expect(window.location.search).toBe("");
    expect(window.location.hash).toBe("");
  });

  it("/#route=/apps&endpoint=e&token=t → /apps (retired credentials dropped)", () => {
    setUrl("/#route=/apps&endpoint=e&token=t");
    canonicalizeLegacyHashRoute();
    expect(window.location.pathname).toBe("/apps");
    expect(window.location.hash).toBe("");
  });

  it("moves a legacy source param into the query", () => {
    setUrl("/#route=/add&source=github.com%2Fo%2Fr");
    canonicalizeLegacyHashRoute();
    expect(window.location.pathname).toBe("/add");
    expect(window.location.search).toBe("?source=github.com%2Fo%2Fr");
    expect(window.location.hash).toBe("");
  });

  it("rejects a protocol-relative route (falls back to /) and drops it", () => {
    setUrl("/#route=//evil.example&token=t&continuation_id=c1");
    canonicalizeLegacyHashRoute();
    expect(window.location.pathname).toBe("/");
    // route and the retired credential are gone; other params survive
    const params = new URLSearchParams(window.location.hash.slice(1));
    expect(params.has("route")).toBe(false);
    expect(params.has("token")).toBe(false);
    expect(params.get("continuation_id")).toBe("c1");
  });

  it("strips a bare retired-credential fragment even with no route param", () => {
    setUrl("/#endpoint=e&token=t");
    canonicalizeLegacyHashRoute();
    expect(window.location.pathname).toBe("/");
    expect(window.location.hash).toBe("");
  });

  it("does nothing when the fragment holds neither a route nor credentials", () => {
    setUrl("/#continuation_id=c1");
    const before = window.location.href;
    canonicalizeLegacyHashRoute();
    expect(window.location.href).toBe(before);
  });
});

// The Desktop Runtime mode (its connect gate, its disjoint AppShell tree, and
// the isRuntimeRoute() gate that selected it) is retired. The routes it owned
// are now ordinary routes with no local-runtime precondition, and the account
// routes below were never gated on one. This guards the retirement: a
// reintroduced runtime gate would have to re-export something here.
describe("Desktop Runtime mode is retired", () => {
  it("exports no runtime-route gate", async () => {
    const parser = await import("./routeParser");
    expect("isRuntimeRoute" in parser).toBe(false);
  });

  it.each(["/", "/run", "/runners", "/app", "/settings", "/a/pocketllm"])(
    "%s parses as an ordinary account route",
    (route) => {
      setUrl(route);
      expect(parseRoute()).toBe(route);
    },
  );
});

describe("Capsule Hub routes", () => {
  it("parses the public list", () => {
    expect(parseCapsuleHubRoute("/capsules")).toEqual({ kind: "list" });
    expect(parseCapsuleHubRoute("/capsules/")).toEqual({ kind: "list" });
    expect(parseCapsuleHubRoute("/capsules?view=all")).toEqual({
      kind: "list",
    });
  });

  it("parses one public Capsule", () => {
    expect(parseCapsuleHubRoute("/capsules/koh0920/interop-static")).toEqual({
      kind: "detail",
      owner: "koh0920",
      name: "interop-static",
    });
    expect(parseCapsuleHubRoute("/capsules/koh0920/interop-static/")).toEqual({
      kind: "detail",
      owner: "koh0920",
      name: "interop-static",
    });
  });

  it("decodes both segments and ignores the query", () => {
    expect(
      parseCapsuleHubRoute("/capsules/ato%20labs/my%20app?tag=latest"),
    ).toEqual({ kind: "detail", owner: "ato labs", name: "my app" });
  });

  it("builds the canonical detail path", () => {
    expect(capsuleHubDetailPath("koh0920", "interop-static")).toBe(
      "/capsules/koh0920/interop-static",
    );
    expect(capsuleHubDetailPath("ato labs", "my/app")).toBe(
      "/capsules/ato%20labs/my%2Fapp",
    );
  });

  it.each([
    "/capsules/a",
    "/capsules/a/b/c",
    "/capsules//b",
    "/capsules/a/",
    "/capsulesx",
    "/capsules/a/%",
    "/capsules/a/..",
  ])("rejects %s", (route) => {
    expect(parseCapsuleHubRoute(route)).toBeNull();
  });

  it("keeps other routes out of the Hub parser", () => {
    expect(parseCapsuleHubRoute("/")).toBeNull();
    expect(parseCapsuleHubRoute("/settings")).toBeNull();
    expect(parseCapsuleHubRoute("/a/interop-static")).toBeNull();
    expect(parseCapsuleHubRoute("/apps/cinst_1/open")).toBeNull();
  });

  it("does not change parseRoute for the Hub paths", () => {
    setUrl("/capsules");
    expect(parseRoute()).toBe("/capsules");
    setUrl("/capsules/koh0920/interop-static?tag=latest");
    expect(parseRoute()).toBe("/capsules/koh0920/interop-static");
  });

  it("leaves the existing routes unchanged", () => {
    for (const route of ["/", "/settings", "/a/pocketllm", "/runners"]) {
      expect(parseCapsuleHubRoute(route)).toBeNull();
      setUrl(route);
      expect(parseRoute()).toBe(route);
    }
  });
});


