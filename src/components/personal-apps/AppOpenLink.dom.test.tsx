// @vitest-environment jsdom
//
// Opening an app on a self-hosted installation: the control is a same-origin
// form POST to the grant route, submitted into a new browsing context (the
// PWA's CSP allows forms only to its own origin; the host's open page that
// follows hands the new tab to the app). The hosted connection keeps its plain
// new-tab anchor.
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import AppOpenLink from "./AppOpenLink";
import type { PersonalApp } from "./types";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const app = {
  instance_id: "cinst/1",
  host_slug: "mail",
  display_name: "Mail",
  role: "owner",
  app_url: "https://mail.example.invalid/",
} as PersonalApp;

let container: HTMLDivElement;
let root: Root | null = null;

async function render(): Promise<void> {
  container = document.createElement("div");
  document.body.appendChild(container);
  await act(async () => {
    root = createRoot(container);
    root.render(
      <AppOpenLink app={app} className="app-tile-main">
        Open
      </AppOpenLink>,
    );
  });
}

const control = () => container.querySelector<HTMLButtonElement>("button")!;

beforeEach(() => {
  vi.stubEnv("VITE_ATO_DISTRIBUTION", "selfhost");
});

afterEach(() => {
  act(() => root?.unmount());
  root = null;
  container?.remove();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  document.body.innerHTML = "";
});

describe("opening a self-hosted app", () => {
  it("submits the grant form into a new browsing context", async () => {
    await render();

    const form = container.querySelector<HTMLFormElement>("form.app-open-form")!;
    expect(form).toBeTruthy();
    expect(form.method).toBe("post");
    // A same-origin POST is the only form target `form-action 'self'` allows;
    // the host's page that follows it holds the ticket exchange.
    expect(form.getAttribute("action")).toBe(
      "/v1/selfhost/surfaces/cinst%2F1/open",
    );
    // A new tab: the browser makes the navigation the person asked for, so no
    // popup blocker is involved, and `noopener` keeps the app out of this tab.
    expect(form.getAttribute("target")).toBe("_blank");
    expect(form.getAttribute("rel")).toBe("noopener");
    expect(form.querySelector("input[name='ticket']")).toBeNull();
    expect(form.querySelector("input")).toBeNull();

    // The tile itself is the form's submit control.
    expect(control().getAttribute("type")).toBe("submit");
    expect(control().form).toBe(form);
    expect(control().textContent).toBe("Open");
    expect(control().className).toContain("app-tile-main");
  });

  it("asks for no ticket and opens no window from script", async () => {
    const fetcher = vi.fn();
    const opened = vi.spyOn(window, "open").mockImplementation(() => null);
    vi.stubGlobal("fetch", fetcher);

    await render();

    expect(fetcher).not.toHaveBeenCalled();
    expect(opened).not.toHaveBeenCalled();
    // Nothing of the old scripted wait is drawn: there is nothing to wait for
    // on this page, the app opens beside it.
    expect(container.querySelector(".app-open-spinner")).toBeNull();
    expect(container.querySelector('[role="status"]')).toBeNull();
  });

  it("is the same native form where the browser has no fetch", async () => {
    vi.stubGlobal("fetch", undefined);
    await render();

    const form = container.querySelector<HTMLFormElement>("form.app-open-form")!;
    expect(form.method).toBe("post");
    expect(form.getAttribute("action")).toBe(
      "/v1/selfhost/surfaces/cinst%2F1/open",
    );
    expect(form.getAttribute("target")).toBe("_blank");
    expect(form.getAttribute("rel")).toContain("noopener");
  });

  it("stays a plain new-tab link on the hosted connection", async () => {
    vi.stubEnv("VITE_ATO_DISTRIBUTION", "");
    await render();

    const anchor = container.querySelector("a")!;
    expect(anchor.getAttribute("target")).toBe("_blank");
    expect(anchor.getAttribute("rel")).toBe("noopener");
    expect(anchor.getAttribute("href")).toBe("https://mail.example.invalid/");
    expect(container.querySelector("form")).toBeNull();
  });
});
