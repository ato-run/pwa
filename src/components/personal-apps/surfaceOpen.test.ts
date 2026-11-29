// @vitest-environment jsdom
//
// The self-hosted app session: the host hands back a ticket, and the page
// completes the exchange with a real top-level form POST. The ticket is never
// in a URL, storage or a log — only in the hidden form field.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  canOpenWithScript,
  parseSurfaceEmbed,
  parseSurfaceOpenTicket,
  requestSurfaceEmbed,
  requestSurfaceOpen,
  submitSurfaceTicket,
  surfaceEmbedAction,
  surfaceOpenAction,
} from "./surfaceOpen";

let submitted: HTMLFormElement[] = [];

beforeEach(() => {
  submitted = [];
  vi.spyOn(HTMLFormElement.prototype, "submit").mockImplementation(function (
    this: HTMLFormElement,
  ) {
    submitted.push(this);
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  document.body.innerHTML = "";
});

describe("the self-hosted app session ticket", () => {
  it("names the grant route for the instance", () => {
    expect(surfaceOpenAction("cinst/1")).toBe(
      "/v1/selfhost/surfaces/cinst%2F1/open",
    );
  });

  it("reads the exchange and its ticket", () => {
    expect(
      parseSurfaceOpenTicket({
        exchange_url: "https://mail.example.invalid/_ato/ticket",
        ticket: "tkt_1",
        expires_at: "2026-01-01T00:00:00.000Z",
      }),
    ).toEqual({
      exchange_url: "https://mail.example.invalid/_ato/ticket",
      ticket: "tkt_1",
    });
  });

  it("resolves a same-origin exchange against this page", () => {
    expect(
      parseSurfaceOpenTicket({ exchange_url: "/_ato/ticket", ticket: "tkt_2" })
        .exchange_url,
    ).toBe(new URL("/_ato/ticket", window.location.href).href);
  });

  it("refuses a payload that is not a navigable exchange", () => {
    for (const payload of [
      null,
      [],
      {},
      { exchange_url: "https://mail.example.invalid/", ticket: "" },
      { exchange_url: "javascript:alert(1)", ticket: "tkt_1" },
      { exchange_url: "https://mail.example.invalid/", ticket: 1 },
    ]) {
      expect(() => parseSurfaceOpenTicket(payload)).toThrow(
        "invalid_surface_open",
      );
    }
  });

  it("asks for JSON and reads the ticket", async () => {
    const fetcher = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        exchange_url: "https://mail.example.invalid/_ato/ticket",
        ticket: "tkt_1",
        expires_at: "2026-01-01T00:00:00.000Z",
      }),
    }));
    await expect(
      requestSurfaceOpen("cinst_1", { fetch: fetcher as unknown as typeof fetch }),
    ).resolves.toEqual({
      exchange_url: "https://mail.example.invalid/_ato/ticket",
      ticket: "tkt_1",
    });
    expect(fetcher).toHaveBeenCalledWith(
      "/v1/selfhost/surfaces/cinst_1/open",
      {
        method: "POST",
        credentials: "same-origin",
        headers: { Accept: "application/json" },
      },
    );
  });

  it("rejects when the host refuses or answers something else", async () => {
    await expect(
      requestSurfaceOpen("cinst_1", {
        fetch: vi.fn(async () => ({ ok: false, status: 503 })) as unknown as typeof fetch,
      }),
    ).rejects.toThrow("selfhost_surface_open_http_503");

    await expect(
      requestSurfaceOpen("cinst_1", {
        fetch: vi.fn(async () => ({
          ok: true,
          status: 200,
          json: async () => {
            throw new SyntaxError("not json");
          },
        })) as unknown as typeof fetch,
      }),
    ).rejects.toThrow("invalid_surface_open");
  });

  it("submits the ticket as a hidden form to the exchange", () => {
    submitSurfaceTicket({
      exchange_url: "https://mail.example.invalid/_ato/ticket",
      ticket: "tkt_1",
    });

    const form = submitted[0];
    expect(form).toBeTruthy();
    expect(form.method).toBe("post");
    expect(form.getAttribute("action")).toBe(
      "https://mail.example.invalid/_ato/ticket",
    );
    expect(form.hidden).toBe(true);
    const field = form.querySelector<HTMLInputElement>("input[name='ticket']");
    expect(field?.type).toBe("hidden");
    expect(field?.value).toBe("tkt_1");
    // Not in a URL or storage: the ticket exists only on its way to the host.
    expect(form.getAttribute("action")).not.toContain("tkt_1");
    expect(window.location.href).not.toContain("tkt_1");
    expect(localStorage.getItem("tkt_1")).toBeNull();
  });

  it("is answered by whether this browser can script the exchange", () => {
    expect(canOpenWithScript()).toBe(true);
    vi.stubGlobal("fetch", undefined);
    expect(canOpenWithScript()).toBe(false);
  });
});

describe("the host's embedding answer", () => {
  it("names the embed route for the instance", () => {
    expect(surfaceEmbedAction("cinst/1")).toBe(
      "/v1/selfhost/surfaces/cinst%2F1/embed",
    );
  });

  it("reads the decision and the observation", () => {
    expect(parseSurfaceEmbed({ mode: "app", frameable: null })).toEqual({
      mode: "app",
      frameable: null,
    });
    expect(parseSurfaceEmbed({ mode: "app", frameable: false })).toEqual({
      mode: "app",
      frameable: false,
    });
    expect(parseSurfaceEmbed({ mode: "allow", frameable: true })).toEqual({
      mode: "allow",
      frameable: true,
    });
  });

  it("refuses a payload it cannot use", () => {
    for (const payload of [
      null,
      [],
      "allow",
      {},
      { mode: "permissive", frameable: true },
      { mode: "app", frameable: "yes" },
      { mode: "app" },
    ]) {
      expect(parseSurfaceEmbed(payload)).toBeNull();
    }
  });

  it("asks for JSON and treats every failure as no answer", async () => {
    const fetcher = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({ mode: "app", frameable: false }),
    }));
    await expect(
      requestSurfaceEmbed("cinst_1", {
        fetch: fetcher as unknown as typeof fetch,
      }),
    ).resolves.toEqual({ mode: "app", frameable: false });
    expect(fetcher).toHaveBeenCalledWith(
      "/v1/selfhost/surfaces/cinst_1/embed",
      { credentials: "same-origin", headers: { Accept: "application/json" } },
    );

    for (const failure of [
      { ok: false, status: 404 },
      {
        ok: true,
        status: 200,
        json: async () => {
          throw new SyntaxError("not json");
        },
      },
      { ok: true, status: 200, json: async () => ({ mode: "app" }) },
    ]) {
      await expect(
        requestSurfaceEmbed("cinst_1", {
          fetch: vi.fn(async () => failure) as unknown as typeof fetch,
        }),
      ).resolves.toBeNull();
    }
    await expect(
      requestSurfaceEmbed("cinst_1", {
        fetch: vi.fn(async () => {
          throw new TypeError("network");
        }) as unknown as typeof fetch,
      }),
    ).resolves.toBeNull();
  });
});
