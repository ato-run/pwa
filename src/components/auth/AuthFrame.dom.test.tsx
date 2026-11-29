// @vitest-environment jsdom
//
// The shared card keeps the hosted look unless the operating organization set
// branding: then its logo (or a neutral mark), its name in the heading and the
// small "Powered by Ato" footer take over, and nothing else moves.
import { describe, it, expect, afterEach } from "vitest";
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import type { Branding } from "@/app/branding";
import { coreExtensions } from "@/app/extensions/core";
import { installExtensions } from "@/app/extensions/registry";
import { brandingSignInHeading } from "@/selfhost/branding";
import AuthFrame from "./AuthFrame";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const acme: Branding = {
  name: "Acme",
  pageTitle: "Acme Cloud",
  accentColor: "#3366ff",
  logoUrl: "/v1/selfhost/branding/logo?v=1",
  faviconUrl: null,
  custom: true,
};

let container: HTMLDivElement;
let root: Root | null = null;

function render(children: ReactNode): void {
  container = document.createElement("div");
  document.body.appendChild(container);
  act(() => {
    root = createRoot(container);
    root.render(<>{children}</>);
  });
}

afterEach(() => {
  act(() => root?.unmount());
  root = null;
  container?.remove();
  installExtensions(coreExtensions);
});

describe("AuthFrame", () => {
  it("draws today's hosted card when no organization branding is installed", () => {
    installExtensions(coreExtensions);
    render(<AuthFrame wordmark="Ato" heading="Sign in to Ato"><p>methods</p></AuthFrame>);

    const card = container.querySelector(".auth-card")!;
    expect(container.querySelector(".org-brand")).toBeNull();
    expect(container.querySelector(".auth-powered")).toBeNull();
    expect(card.querySelector(".auth-brand img")?.getAttribute("src")).toBe("/icons/ato-icon-no-border.svg");
    expect(card.querySelector("h1")?.textContent).toBe("Sign in to Ato");
    expect(card.textContent).toContain("methods");
  });

  it("shows the organization's logo, its name in the heading and Powered by Ato", () => {
    installExtensions(coreExtensions, { branding: acme });
    render(
      <AuthFrame wordmark="Ato" heading={brandingSignInHeading(acme)}>
        <p>methods</p>
      </AuthFrame>,
    );

    const card = container.querySelector(".auth-card")!;
    const logo = card.querySelector(".auth-brand img")!;
    expect(logo.getAttribute("src")).toBe("/v1/selfhost/branding/logo?v=1");
    expect(logo.getAttribute("alt")).toBe("");
    expect(logo.getAttribute("width")).toBe("30");
    expect(card.querySelector("h1")?.textContent).toBe("Sign in to Acme");
    expect(container.querySelector(".auth-powered")?.textContent).toContain("Powered by");
    expect(container.querySelector(".auth-powered")?.textContent).toContain("Ato");
    // The Ato lockup gives way to the organization's mark in the brand area.
    expect(card.querySelector(".auth-brand .ato-logo-wordmark")).toBeNull();
  });

  it("uses a neutral mark when the organization has a name but no logo", () => {
    installExtensions(coreExtensions, { branding: { ...acme, logoUrl: null } });
    render(<AuthFrame wordmark="Ato" heading={brandingSignInHeading({ ...acme, logoUrl: null })}><p>methods</p></AuthFrame>);

    expect(container.querySelector(".auth-brand img")).toBeNull();
    expect(container.querySelector(".org-brand__icon svg")).not.toBeNull();
    expect(container.querySelector("h1")?.textContent).toBe("Sign in to Acme");
    expect(container.querySelector(".auth-powered")?.textContent).toContain("Powered by");
    expect(container.querySelector(".auth-powered .ato-logo-wordmark")?.textContent).toBe("Ato");
  });

  it("keeps the language picker by default and drops it when asked", () => {
    installExtensions(coreExtensions);
    render(<AuthFrame wordmark="Ato" heading="Sign in to Ato"><p>methods</p></AuthFrame>);
    expect(container.querySelector(".auth-card .language-select")).not.toBeNull();
    act(() => root?.unmount());
    container.remove();

    render(<AuthFrame wordmark="Ato" heading="Sign in to Ato" languageSelect={false}><p>methods</p></AuthFrame>);
    expect(container.querySelector(".language-select")).toBeNull();
    expect(container.querySelector("h1")?.textContent).toBe("Sign in to Ato");
  });

  it("keeps the Powered by attribution in English whatever the language", async () => {
    const { setLocale } = await import("@/i18n/locale");
    await setLocale("ja", false);
    try {
      installExtensions(coreExtensions, { branding: acme });
      render(<AuthFrame wordmark="Ato" heading={brandingSignInHeading(acme)}><p>methods</p></AuthFrame>);
      const powered = container.querySelector(".auth-powered span[lang='en']");
      expect(powered?.textContent).toBe("Powered by");
    } finally {
      await setLocale("en", false);
    }
  });
});
