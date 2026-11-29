// @vitest-environment jsdom
//
// The PWA half of the compatibility contract: what the fetcher stamps, what a
// 426 does to the gate, and the reload-loop guard.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  PWA_BUILD,
  checkApiCompatibility,
  getPwaCompatibilityState,
  installApiFetchCompatibility,
  requestPwaUpdate,
  resetPwaCompatibilityForTests,
  subscribePwaCompatibility,
} from "./clientContract";

const API = "https://api.ato.run";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  vi.stubEnv("VITE_ACCOUNT_API_BASE_URL", API);
  fetchMock = vi.fn(async () => jsonResponse({}));
  vi.stubGlobal("fetch", fetchMock);
  installApiFetchCompatibility();
  window.sessionStorage.clear();
});

afterEach(() => {
  resetPwaCompatibilityForTests();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

function sentHeaders(callIndex = 0): Headers {
  const init = fetchMock.mock.calls[callIndex]?.[1] as RequestInit | undefined;
  return new Headers(init?.headers);
}

describe("API-origin fetch stamping", () => {
  it("keeps an empty startup POST safelisted while preserving the compatibility contract", async () => {
    await window.fetch(`${API}/v1/discover/apps/plaza/start`, { method: "POST", credentials: "include", headers: { Accept: "application/json" } });
    const url = new URL(String(fetchMock.mock.calls[0][0]));
    expect(url.searchParams.get("__ato_client_contract")).toBe("1");
    expect(url.searchParams.get("__ato_client_build")).toBe(PWA_BUILD);
    expect(sentHeaders().has("X-Ato-Client-Contract")).toBe(false);
    expect(sentHeaders().has("Content-Type")).toBe(false);
    expect(fetchMock.mock.calls[0][1]?.credentials).toBe("include");
  });
  it("adds the client type/contract/build headers to API requests", async () => {
    await window.fetch(`${API}/v1/store/home`);
    const headers = sentHeaders();
    expect(headers.get("X-Ato-Client-Type")).toBe("pwa");
    expect(headers.get("X-Ato-Client-Contract")).toBe("1");
    expect(headers.get("X-Ato-Client-Build")).toBe(PWA_BUILD);
  });

  it("does not touch non-API origins", async () => {
    await window.fetch("https://github.com/foo/bar");
    const headers = sentHeaders();
    expect(headers.has("X-Ato-Client-Contract")).toBe(false);
    expect(headers.has("X-Ato-Client-Type")).toBe(false);
  });

  it("preserves caller-supplied headers", async () => {
    await window.fetch(`${API}/v1/foo`, {
      headers: { Authorization: "Bearer token" },
    });
    const headers = sentHeaders();
    expect(headers.get("Authorization")).toBe("Bearer token");
    expect(headers.get("X-Ato-Client-Contract")).toBe("1");
  });
});

describe("426 handling", () => {
  it("absorbs the compatibility 426 instead of returning it to callers", async () => {
    fetchMock.mockResolvedValueOnce(
      jsonResponse({ error: "pwa_update_required", min_pwa_contract: 2 }, 426),
    );

    let settled: "resolved" | "rejected" | null = null;
    const pending = window.fetch(`${API}/v1/store/home`);
    pending.then(
      () => {
        settled = "resolved";
      },
      () => {
        settled = "rejected";
      },
    );

    await vi.waitFor(() => {
      expect(getPwaCompatibilityState()).toEqual({
        phase: "update_required",
        minApiContract: 2,
      });
    });
    await Promise.resolve();
    // The caller never sees the response (or an error): the gate absorbs it.
    expect(settled).toBeNull();
  });

  it("returns a 426 that is not the compatibility fence", async () => {
    fetchMock.mockResolvedValueOnce(
      jsonResponse({ error: "websocket_required" }, 426),
    );

    const response = await window.fetch(`${API}/v1/activities/room`);

    expect(response.status).toBe(426);
    expect(getPwaCompatibilityState().phase).toBe("compatible");
  });

  it("does not open the gate for a compatibility-shaped 426 from a non-API origin", async () => {
    fetchMock.mockResolvedValueOnce(
      jsonResponse({ error: "pwa_update_required", min_pwa_contract: 2 }, 426),
    );

    const response = await window.fetch("https://github.com/foo/bar");

    expect(response.status).toBe(426);
    expect(getPwaCompatibilityState().phase).toBe("compatible");
  });

  it("stops at update_failed when the same build already attempted an update", async () => {
    window.sessionStorage.setItem("ato.pwa.update_attempt_build", PWA_BUILD);
    fetchMock.mockResolvedValueOnce(
      jsonResponse({ error: "pwa_update_required", min_pwa_contract: 2 }, 426),
    );

    void window.fetch(`${API}/v1/store/home`);

    await vi.waitFor(() => {
      expect(getPwaCompatibilityState().phase).toBe("update_failed");
    });
  });
});

describe("desktop distribution", () => {
  it("does not install the fetch layer, probe, or open a gate", async () => {
    resetPwaCompatibilityForTests();
    vi.stubEnv("VITE_ATO_DISTRIBUTION", "desktop");
    installApiFetchCompatibility();

    fetchMock.mockResolvedValue(
      jsonResponse({ error: "pwa_update_required", min_pwa_contract: 2 }, 426),
    );

    // window.fetch is unpatched: the raw 426 reaches the caller and no gate.
    const response = await window.fetch(`${API}/v1/store/home`);
    expect(response.status).toBe(426);

    await checkApiCompatibility({ force: true });
    expect(getPwaCompatibilityState().phase).toBe("compatible");
  });
});

describe("compatibility probe", () => {
  it("requires an update when the API raises min_pwa_contract above ours", async () => {
    fetchMock.mockResolvedValueOnce(
      jsonResponse({ api_contract: 3, min_pwa_contract: 2 }),
    );

    await checkApiCompatibility({ force: true });

    expect(getPwaCompatibilityState()).toEqual({
      phase: "update_required",
      minApiContract: 2,
    });
  });

  it("stays compatible when min_pwa_contract is within reach", async () => {
    fetchMock.mockResolvedValueOnce(
      jsonResponse({ api_contract: 1, min_pwa_contract: 1 }),
    );

    await checkApiCompatibility({ force: true });

    expect(getPwaCompatibilityState().phase).toBe("compatible");
  });

  it("does not refetch within the minimum interval", async () => {
    fetchMock.mockResolvedValue(jsonResponse({ min_pwa_contract: 1 }));

    await checkApiCompatibility({ force: true });
    await checkApiCompatibility();

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("does not probe again once an update is required", async () => {
    fetchMock.mockResolvedValue(
      jsonResponse({ api_contract: 2, min_pwa_contract: 2 }),
    );
    await checkApiCompatibility({ force: true });
    await checkApiCompatibility({ force: true });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe("update flow", () => {
  it("delivers a state snapshot to subscribers", async () => {
    const listener = vi.fn();
    const unsubscribe = subscribePwaCompatibility(listener);
    fetchMock.mockResolvedValueOnce(jsonResponse({ min_pwa_contract: 2 }));
    await checkApiCompatibility({ force: true });
    expect(listener).toHaveBeenCalled();
    unsubscribe();
  });

  it("reloads with a cache-buster and records the attempt", async () => {
    const replace = vi.fn();
    const originalLocation = window.location;
    Object.defineProperty(window, "location", {
      configurable: true,
      value: { href: "https://ato.run/", replace, reload: vi.fn() },
    });
    const registrationUpdate = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "serviceWorker", {
      configurable: true,
      value: {
        getRegistration: vi.fn().mockResolvedValue({ update: registrationUpdate }),
        addEventListener: vi.fn((_event: string, handler: () => void) => handler()),
        removeEventListener: vi.fn(),
      },
    });

    try {
      await requestPwaUpdate();
      expect(registrationUpdate).toHaveBeenCalled();
      expect(replace).toHaveBeenCalledTimes(1);
      expect(replace.mock.calls[0][0]).toContain("ato_update=");
      expect(window.sessionStorage.getItem("ato.pwa.update_attempt_build")).toBe(
        PWA_BUILD,
      );
    } finally {
      Object.defineProperty(window, "location", {
        configurable: true,
        value: originalLocation,
      });
      Reflect.deleteProperty(navigator, "serviceWorker");
    }
  });
});
