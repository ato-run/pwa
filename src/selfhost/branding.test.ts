// @vitest-environment jsdom
//
// The host's branding is optional: the loader must always resolve to something
// the screens can draw, and the favicon/accent it applies must stay inside the
// page's CSP (style APIs, never a style element or attribute string).
import { afterEach, describe, expect, it, vi } from "vitest";
import { atoBranding } from "@/app/branding";
import { applyBranding, brandForeground, loadBranding, parseBranding } from "./branding";

const json = (body: unknown, status = 200): Response => ({
  ok: status >= 200 && status < 300,
  status,
  json: async () => body,
}) as unknown as Response;
const reply = (body: unknown, status = 200) => (async () => json(body, status)) as unknown as typeof fetch;

afterEach(() => {
  vi.unstubAllGlobals();
  document.head.innerHTML = "";
  document.documentElement.removeAttribute("style");
  document.title = "";
});

describe("self-hosted branding loader", () => {
  it("maps the host's answer to the branding the screens read", async () => {
    const fetcher = vi.fn(reply({
      display_name: "Acme",
      page_title: "Acme Cloud",
      accent_color: "#3366ff",
      logo_url: "/v1/selfhost/branding/logo?v=1",
      favicon_url: "/v1/selfhost/branding/favicon?v=1",
    }));
    await expect(loadBranding({ fetch: fetcher as unknown as typeof fetch })).resolves.toEqual({
      name: "Acme",
      pageTitle: "Acme Cloud",
      accentColor: "#3366ff",
      logoUrl: "/v1/selfhost/branding/logo?v=1",
      faviconUrl: "/v1/selfhost/branding/favicon?v=1",
      custom: true,
    });
    expect(fetcher).toHaveBeenCalledWith("/v1/selfhost/branding", expect.objectContaining({ credentials: "same-origin" }));
  });

  it("keeps the Ato look for an older host that answers 404", async () => {
    await expect(loadBranding({ fetch: reply({ error: "not_found" }, 404) })).resolves.toEqual(atoBranding);
  });

  it("keeps the Ato look when the host does not answer in time", async () => {
    const fetcher = (async (_input: RequestInfo | URL, init?: RequestInit) => new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
    })) as unknown as typeof fetch;
    const started = Date.now();
    await expect(loadBranding({ fetch: fetcher, timeoutMs: 20 })).resolves.toEqual(atoBranding);
    expect(Date.now() - started).toBeLessThan(1000);
  });

  it("keeps the Ato look when the body is malformed", async () => {
    for (const body of [
      null,
      "branding",
      [],
      { display_name: 42 },
      { display_name: "" },
      { display_name: "x".repeat(81) },
      { accent_color: "red" },
      { accent_color: "#3366f" },
      { logo_url: "https://evil.example/logo.png" },
      { logo_url: "//evil.example/logo.png" },
      { logo_url: "/elsewhere/logo.png" },
      { favicon_url: "/v1/selfhost/branding/../../secret" },
    ]) {
      await expect(loadBranding({ fetch: reply(body) })).resolves.toEqual(atoBranding);
    }
  });

  it("is custom only when the organization set a name or a logo", () => {
    expect(parseBranding({ accent_color: "#3366ff" }).custom).toBe(false);
    expect(parseBranding({ display_name: "Acme" }).custom).toBe(true);
    expect(parseBranding({ logo_url: "/v1/selfhost/branding/logo?v=1" }).custom).toBe(true);
    expect(parseBranding({})).toEqual(atoBranding);
  });
});

describe("branding accent", () => {
  it("picks the text colour with the higher contrast against the accent", () => {
    expect(brandForeground("#111111")).toBe("#ffffff");
    expect(brandForeground("#3366ff")).toBe("#ffffff");
    expect(brandForeground("#f5e6c8")).toBe("#111111");
    expect(brandForeground("#ffffff")).toBe("#111111");
  });
});

describe("applyBranding", () => {
  const branded = {
    ...atoBranding,
    name: "Acme",
    accentColor: "#3366ff",
    faviconUrl: "/v1/selfhost/branding/favicon?v=2",
    custom: true,
  };

  it("replaces the document's favicon and sets the brand variables", () => {
    const stale = document.createElement("link");
    stale.rel = "icon";
    stale.setAttribute("href", "/favicon.ico");
    document.head.append(stale);

    applyBranding(branded);

    const icons = [...document.querySelectorAll('link[rel="icon"]')];
    expect(icons).toHaveLength(1);
    expect(icons[0].getAttribute("href")).toBe("/v1/selfhost/branding/favicon?v=2");
    expect(document.documentElement.style.getPropertyValue("--brand-accent")).toBe("#3366ff");
    expect(document.documentElement.style.getPropertyValue("--brand-accent-fg")).toBe("#ffffff");
  });

  it("uses the sign-in logo as the favicon when the organization set no favicon", () => {
    applyBranding({ ...branded, faviconUrl: null, logoUrl: "/v1/selfhost/branding/logo?v=3" });
    const icons = [...document.querySelectorAll('link[rel="icon"]')];
    expect(icons).toHaveLength(1);
    expect(icons[0].getAttribute("href")).toBe("/v1/selfhost/branding/logo?v=3");
  });

  it("replaces the whole icon set the self-hosted page declares", () => {
    // What selfhost/index.html ships: an .ico plus its PNG sizes.
    for (const [href, sizes] of [
      ["/favicon.ico", "16x16 32x32 48x48"],
      ["/favicon-32.png", "32x32"],
      ["/favicon-16.png", "16x16"],
      ["/favicon.png", "512x512"],
    ]) {
      const link = document.createElement("link");
      link.rel = "icon";
      link.setAttribute("href", href);
      link.setAttribute("sizes", sizes);
      document.head.append(link);
    }

    applyBranding(branded);

    const icons = [...document.querySelectorAll('link[rel="icon"]')];
    expect(icons).toHaveLength(1);
    expect(icons[0].getAttribute("href")).toBe("/v1/selfhost/branding/favicon?v=2");
  });

  it("adds a favicon when the document has none", () => {
    applyBranding(branded);
    const icon = document.querySelector('link[rel="icon"]');
    expect(icon).not.toBeNull();
    expect(icon!.getAttribute("href")).toBe("/v1/selfhost/branding/favicon?v=2");
  });

  it("leaves the Ato document alone when no branding is set", () => {
    applyBranding(atoBranding);
    expect(document.querySelector('link[rel="icon"]')).toBeNull();
    expect(document.documentElement.getAttribute("style")).toBeNull();
  });
});
