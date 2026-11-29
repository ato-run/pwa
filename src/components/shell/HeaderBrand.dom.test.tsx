// @vitest-environment jsdom
//
// The shell header is the same component in every distribution: with Ato
// branding it draws the Ato lockup, with an organization's branding its logo
// and name.
import { describe, it, expect, afterEach } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import type { Branding } from "@/app/branding";
import { coreExtensions } from "@/app/extensions/core";
import { installExtensions } from "@/app/extensions/registry";
import HeaderBrand from "./HeaderBrand";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const acme: Branding = {
  name: "Acme",
  pageTitle: null,
  accentColor: null,
  logoUrl: "/v1/selfhost/branding/logo?v=1",
  faviconUrl: null,
  custom: true,
};

let container: HTMLDivElement;
let root: Root | null = null;

function render(): void {
  container = document.createElement("div");
  document.body.appendChild(container);
  act(() => {
    root = createRoot(container);
    root.render(<HeaderBrand className="gallery-header-brand" href="/" label="Home" title="Home" />);
  });
}

afterEach(() => {
  act(() => root?.unmount());
  root = null;
  container?.remove();
  installExtensions(coreExtensions);
});

describe("HeaderBrand", () => {
  it("keeps the Ato lockup for hosted ato.run", () => {
    installExtensions(coreExtensions);
    render();
    expect(container.querySelector(".org-brand")).toBeNull();
    expect(container.querySelector("img")?.getAttribute("src")).toBe("/icons/ato-icon-no-border.svg");
    expect(container.querySelector(".ato-logo-wordmark")?.textContent).toBe("ato.run");
  });

  it("shows the organization's logo and name when branding is installed", () => {
    installExtensions(coreExtensions, { branding: acme });
    render();
    expect(container.querySelector(".ato-logo-wordmark")).toBeNull();
    expect(container.querySelector(".org-brand__logo")?.getAttribute("src")).toBe("/v1/selfhost/branding/logo?v=1");
    expect(container.querySelector(".org-brand__name")?.textContent).toBe("Acme");
    expect(container.querySelector("a")?.getAttribute("href")).toBe("/");
  });

  it("follows a brand that is installed after it was first drawn", () => {
    // A direct load can draw the shell before the host answers; the brand that
    // arrives later must still reach this screen, not only later renders.
    installExtensions(coreExtensions);
    render();
    expect(container.querySelector(".ato-logo-wordmark")?.textContent).toBe("ato.run");

    act(() => installExtensions(coreExtensions, { branding: acme }));

    expect(container.querySelector(".ato-logo-wordmark")).toBeNull();
    expect(container.querySelector(".org-brand__name")?.textContent).toBe("Acme");
  });

  it("falls back to the neutral mark when the organization has no logo", () => {
    installExtensions(coreExtensions, { branding: { ...acme, logoUrl: null } });
    render();
    expect(container.querySelector(".org-brand__logo")).toBeNull();
    expect(container.querySelector(".org-brand__icon svg")).not.toBeNull();
    expect(container.querySelector(".org-brand__name")?.textContent).toBe("Acme");
  });
});
