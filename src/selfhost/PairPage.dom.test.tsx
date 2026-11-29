// @vitest-environment jsdom
import { act } from "react-dom/test-utils";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import PairPage from "./PairPage";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const host = document.createElement("div");
const root = createRoot(host);
const fetchMock = vi.fn();
vi.stubGlobal("fetch", fetchMock);

/** 32 random bytes base64url-encoded, what "pair" mints. */
const CODE = "A".repeat(43);

async function flush() {
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)); });
}

async function open(hash: string) {
  window.history.replaceState(null, "", "/pair" + hash);
  await act(async () => { root.render(<PairPage />); });
  await flush();
}

const button = (label: string) => [...host.querySelectorAll("button")].find(item => item.textContent === label)!;
const posts = () => fetchMock.mock.calls.filter(call => (call[1] as RequestInit | undefined)?.method === "POST");

afterEach(() => {
  act(() => root.render(null));
  vi.clearAllMocks();
  window.history.replaceState(null, "", "/");
});

describe("self-hosted pairing page", () => {
  it("reads the code out of the fragment and rewrites the URL before anything else", async () => {
    // The fragment is the only place the code may live; the address bar keeps
    // no copy of it and no request runs while the page is being opened.
    await open("#" + CODE);
    expect(window.location.hash).toBe("");
    expect(window.location.pathname).toBe("/pair");
    expect(fetchMock).not.toHaveBeenCalled();
    expect(host.querySelector("h1")?.textContent).toBe("Sign in to Ato");
    expect(host.querySelector(".auth-otp-framing")?.textContent).toBe("Sign in on this browser with the pairing link from the host.");
  });

  it("pairs with the fragment code only when the button is pressed", async () => {
    fetchMock.mockResolvedValue({ ok: true, status: 200 });
    await open("#" + CODE);
    expect(fetchMock).not.toHaveBeenCalled();
    await act(async () => { button("Sign in").click(); });
    await flush();
    expect(posts()).toHaveLength(1);
    expect(fetchMock).toHaveBeenCalledWith("/v1/selfhost/auth/pairing", {
      method: "POST",
      credentials: "same-origin",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ code: CODE }),
    });
  });

  it("opens the library on 200", async () => {
    fetchMock.mockResolvedValue({ ok: true, status: 200 });
    // jsdom's location.assign is a non-writable property; the window binding is
    // the only seam, so forward everything except location to the real window.
    const assign = vi.fn();
    const location = { hash: "#" + CODE, assign };
    const original = window;
    vi.stubGlobal("window", new Proxy(original, {
      get(target, property, receiver) {
        if (property === "location") return location;
        return Reflect.get(target, property, receiver);
      },
    }));
    const restore = () => vi.stubGlobal("window", original);
    try {
      await act(async () => { root.render(<PairPage />); });
      await flush();
      await act(async () => { button("Sign in").click(); });
      await flush();
      expect(assign).toHaveBeenCalledWith("/");
      expect(host.querySelector("[role=alert]")).toBeNull();
    } finally {
      restore();
    }
  });

  it("says a refused pairing link is invalid, expired or spent", async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 401 });
    await open("#" + CODE);
    await act(async () => { button("Sign in").click(); });
    await flush();
    expect(host.querySelector("[role=alert]")?.textContent).toBe("This pairing link is invalid, expired or already used. Run pair on the host again.");
  });

  it("explains a rate limit and any other failure", async () => {
    fetchMock.mockResolvedValueOnce({ ok: false, status: 429 });
    await open("#" + CODE);
    await act(async () => { button("Sign in").click(); });
    await flush();
    expect(host.querySelector("[role=alert]")?.textContent).toBe("Too many requests. Try again shortly.");

    fetchMock.mockResolvedValueOnce({ ok: false, status: 500 });
    await act(async () => { button("Sign in").click(); });
    await flush();
    expect(host.querySelector("[role=alert]")?.textContent).toBe("Could not complete sign-in. Try again.");
  });

  it("posts once for a double click", async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 401 });
    await open("#" + CODE);
    await act(async () => { const signIn = button("Sign in"); signIn.click(); signIn.click(); });
    await flush();
    expect(posts()).toHaveLength(1);
  });

  it("rejects a fragment that is not a pairing code without fetching", async () => {
    await open("#too-short");
    expect(host.querySelector("[role=alert]")?.textContent).toBe("This pairing link is invalid, expired or already used. Run pair on the host again.");
    expect(host.querySelector("button")).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("rejects an empty fragment without fetching", async () => {
    await open("");
    expect(host.querySelector("[role=alert]")?.textContent).toBe("This pairing link is invalid, expired or already used. Run pair on the host again.");
    expect(host.querySelector("button")).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
