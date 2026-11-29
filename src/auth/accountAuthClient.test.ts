// @vitest-environment jsdom
//
// Regression guard for the ato-api#265 review finding: initiateSignIn()
// (and signInWithPasskey()/addPasskey() in passkey.ts) could REJECT instead
// of resolving `{ ok: false }` when the underlying `fetch()` call itself
// failed (offline, DNS failure, a CORS-blocked preflight) — better-auth's
// client has no built-in handling for a rejected fetch, only for a resolved
// Response with a bad status, and nothing in the call chain wrapped the
// `await` in a try/catch. These tests stub the GLOBAL `fetch` to REJECT
// (not merely resolve with a bad status) and drive the REAL
// accountAuthClient (not mocked at its own boundary — see passkey.test.ts's
// doc comment for why that file mocks it instead; this file specifically
// exists to test the seam that file cannot) through accountCallback.ts and
// passkey.ts, proving every entry point resolves `{ ok: false }` instead of
// throwing.
import { describe, it, expect, vi, afterEach } from "vitest";

function rejectingFetch(): typeof fetch {
  return vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
}

describe("accountAuthClient — resilientFetch survives a rejected fetch()", () => {
  afterEach(() => {
    sessionStorage.clear();
    vi.restoreAllMocks();
    vi.resetModules();
  });

  // `initiateSignIn` is no longer a network call at all — it navigates to the
  // first-party /sign-in screen — so there is nothing here for a rejected
  // fetch() to break. The email-OTP send/verify calls it leads to are the ones
  // that go through the client; they are covered by emailOtp.test.ts.
  it("initiateSignIn resolves ok (never throws) even with a rejecting fetch()", async () => {
    const assign = vi.fn();
    Object.defineProperty(window, "location", {
      value: {
        origin: "https://ato.run",
        pathname: "/",
        search: "",
        hash: "#route=/",
        href: "https://ato.run/",
        assign,
      },
      writable: true,
    });
    const fetchMock = rejectingFetch();
    vi.stubGlobal("fetch", fetchMock);

    const { initiateSignIn } = await import("./accountCallback");
    const result = await initiateSignIn();

    expect(result.ok).toBe(true);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(assign).toHaveBeenCalledWith("/sign-in?next=%2F");
  });

  it("signInWithPasskey resolves { ok: false } (never throws/rejects) when fetch() rejects", async () => {
    vi.stubGlobal("fetch", rejectingFetch());

    const { signInWithPasskey } = await import("./passkey");
    const result = await signInWithPasskey();

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.cancelled).toBe(false);
      expect(result.message).toBe("Passkey sign-in failed.");
    }
  });

  it("addPasskey resolves { ok: false } (never throws/rejects) when fetch() rejects", async () => {
    vi.stubGlobal("fetch", rejectingFetch());

    const { addPasskey } = await import("./passkey");
    const result = await addPasskey("My laptop");

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.cancelled).toBe(false);
      expect(result.message).toBe("Could not add passkey.");
    }
  });

  it("fetchAccountSession still rejects predictably (existing try/catch in App.tsx already covers it) rather than hanging", async () => {
    vi.stubGlobal("fetch", rejectingFetch());

    const { fetchAccountSession } = await import("./accountSession");
    // The session read no longer goes through this client; a rejected fetch
    // still surfaces as a rejection for App.tsx's existing try/catch.
    await expect(fetchAccountSession()).rejects.toThrow();
  });
});

describe("mergeBypassHeader — local-dev auth bypass", () => {
  it("adds the header to plain-object headers", async () => {
    const { mergeBypassHeader } = await import("./accountAuthClient");
    expect(
      mergeBypassHeader({ "Content-Type": "application/json" }, "tok"),
    ).toEqual({
      "Content-Type": "application/json",
      "X-Ato-Dev-Bypass": "tok",
    });
  });

  it("adds the header when no headers exist", async () => {
    const { mergeBypassHeader } = await import("./accountAuthClient");
    expect(mergeBypassHeader(undefined, "tok")).toEqual({
      "X-Ato-Dev-Bypass": "tok",
    });
  });

  it("adds the header to a Headers instance without mutating it", async () => {
    const { mergeBypassHeader } = await import("./accountAuthClient");
    const original = new Headers({ "Content-Type": "application/json" });
    const merged = mergeBypassHeader(original, "tok");
    expect(original.has("X-Ato-Dev-Bypass")).toBe(false);
    expect((merged as Headers).get("X-Ato-Dev-Bypass")).toBe("tok");
    expect((merged as Headers).get("Content-Type")).toBe("application/json");
  });

  it("adds the header to header pairs", async () => {
    const { mergeBypassHeader } = await import("./accountAuthClient");
    expect(mergeBypassHeader([["X-Trace", "abc"]], "tok")).toEqual([
      ["X-Trace", "abc"],
      ["X-Ato-Dev-Bypass", "tok"],
    ]);
  });
});
