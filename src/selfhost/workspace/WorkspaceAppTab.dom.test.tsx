// @vitest-environment jsdom
//
// One app tab. Before it frames anything the tab asks the host whether the App
// may be framed (`GET /v1/selfhost/surfaces/:id/embed`); an App that cannot be
// framed is offered in the browser without opening the frame. The app itself is
// opened through the host's own open page: a same-origin form POST whose target
// is this tab's iframe. The host's page then posts the one-time ticket to the
// App host from the management origin, so no ticket and no JSON open request
// ever appears in the web page. A stopped app is not started by looking at it,
// and the host's messages are accepted only from the App's own origin and this
// tab's own iframe window.
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PersonalApp } from "@/components/personal-apps/types";
import WorkspaceAppTab from "./WorkspaceAppTab";
import { workspaceFrameName } from "./ids";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const APP_URL = "https://mail.apps.example.invalid/";
const APP_ORIGIN = "https://mail.apps.example.invalid";
const OPEN_ACTION = "/v1/selfhost/surfaces/cinst_mail/open";
const EMBED_ACTION = "/v1/selfhost/surfaces/cinst_mail/embed";

function app(overrides: Partial<PersonalApp> = {}): PersonalApp {
  return {
    instance_id: "cinst_mail",
    compute_id: "cmp_mail",
    schema_id: "csch_mail",
    display_name: "Mail",
    default_display_name: "Mail",
    icon_color: null,
    icon_glyph: null,
    icon_image_path: null,
    listing_icon_url: null,
    role: "owner",
    origin_kind: "github_public",
    origin_key: null,
    host_slug: "mail",
    app_url: APP_URL,
    status: "active",
    created_at: "2026-09-01T00:00:00.000Z",
    updated_at: "2026-09-02T00:00:00.000Z",
    runtime_state: "ready",
    ...overrides,
  };
}

/** One payload the host's embed route can answer with. */
type EmbedAnswer = {
  mode: "app" | "allow";
  frameable: boolean | null;
};

const embedReply = (body: EmbedAnswer) => ({
  ok: true,
  status: 200,
  json: async () => body,
});

/** Make the host answer the embed question with `body`. */
function answerEmbed(body: EmbedAnswer): void {
  fetchMock.mockImplementation(async () => embedReply(body));
}

let container: HTMLDivElement;
let root: Root | null = null;
let submitted: HTMLFormElement[] = [];
let fetchMock: ReturnType<typeof vi.fn>;

async function flush(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
}

async function waitFor(check: () => boolean, timeoutMs = 2000): Promise<void> {
  const started = Date.now();
  while (!check()) {
    if (Date.now() - started > timeoutMs) throw new Error("timed out");
    await flush();
  }
}

async function render(element: React.ReactElement): Promise<void> {
  container = document.createElement("div");
  document.body.appendChild(container);
  await act(async () => {
    root = createRoot(container);
    root.render(element);
  });
  await flush();
}

const iframe = () =>
  container.querySelector<HTMLIFrameElement>("iframe.workspace-app-frame");
const button = (text: string) =>
  [...container.querySelectorAll<HTMLButtonElement>("button")].find(
    (candidate) => candidate.textContent?.trim() === text,
  )!;
const embeddedRequests = () =>
  fetchMock.mock.calls.filter(([input]) => String(input) === EMBED_ACTION);

function postMessage(data: unknown, options: { origin?: string; source?: unknown } = {}) {
  const frame = iframe();
  return new MessageEvent("message", {
    data,
    origin: options.origin ?? APP_ORIGIN,
    source: (options.source ?? frame?.contentWindow ?? window) as MessageEventSource,
  });
}

async function dispatch(event: MessageEvent): Promise<void> {
  await act(async () => {
    window.dispatchEvent(event);
  });
  await flush();
}

beforeEach(() => {
  submitted = [];
  fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
  // The default answer is the one the gateway gives for an App it has never
  // observed: frame as before, and let its own messages decide.
  answerEmbed({ mode: "app", frameable: null });
  vi.spyOn(HTMLFormElement.prototype, "submit").mockImplementation(function (
    this: HTMLFormElement,
  ) {
    submitted.push(this);
  });
  localStorage.clear();
});

afterEach(() => {
  act(() => root?.unmount());
  root = null;
  container?.remove();
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("workspace app tab — a running app", () => {
  it("asks the host before framing, then submits the open page into its iframe", async () => {
    const onFrameRefused = vi.fn();
    const onFrameAllowed = vi.fn();
    await render(
      <WorkspaceAppTab
        app={app()}
        embed="frame"
        running
        onFrameRefused={onFrameRefused}
        onFrameAllowed={onFrameAllowed}
      />,
    );
    await waitFor(() => submitted.length === 1);

    // The frame question comes first and is the only request: the open itself
    // is the same-origin form POST, not a JSON request.
    expect(embeddedRequests()).toHaveLength(1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(onFrameRefused).not.toHaveBeenCalled();
    expect(onFrameAllowed).not.toHaveBeenCalled();

    const frame = iframe()!;
    expect(frame).toBeTruthy();
    expect(frame.name).toBe(workspaceFrameName("cinst_mail"));
    expect(frame.getAttribute("title")).toBe("Mail");

    const form = submitted[0];
    expect(container.contains(form)).toBe(true);
    expect(form.method).toBe("post");
    expect(form.getAttribute("action")).toBe(OPEN_ACTION);
    expect(form.target).toBe(workspaceFrameName("cinst_mail"));
    expect(form.hidden).toBe(true);
    // The ticket never exists in this page: the host's page holds it.
    expect(form.querySelectorAll("input")).toHaveLength(0);
    expect(form.outerHTML).not.toContain("ticket");
    expect(window.location.href).not.toContain("ticket");
    expect(localStorage.length).toBe(0);
  });

  it("fills the whole tab with the frame, with no bar or heading above it", async () => {
    await render(
      <WorkspaceAppTab
        app={app()}
        embed="frame"
        running
        onFrameRefused={() => {}}
        onFrameAllowed={() => {}}
      />,
    );
    await waitFor(() => submitted.length === 1);

    expect(iframe()).toBeTruthy();
    expect(iframe()!.getAttribute("title")).toBe("Mail");
    // The tab's name and its browser-open control live on the rail/Dock, not in
    // a bar above the frame: the frame gets the whole tab's area.
    expect(container.querySelector(".workspace-app-bar")).toBeNull();
    expect(container.querySelector(".workspace-app-heading")).toBeNull();
    expect(container.querySelector(".workspace-app-name")).toBeNull();
    expect(container.textContent).toBe("");
    expect(container.querySelectorAll("button")).toHaveLength(0);
  });
});

describe("workspace app tab — the host's embedding answer", () => {
  it("offers the browser instead of framing an App the host says cannot be framed", async () => {
    answerEmbed({ mode: "app", frameable: false });
    const onFrameRefused = vi.fn();
    const onFrameAllowed = vi.fn();
    await render(
      <WorkspaceAppTab
        app={app()}
        embed="frame"
        running
        onFrameRefused={onFrameRefused}
        onFrameAllowed={onFrameAllowed}
      />,
    );
    await waitFor(() => onFrameRefused.mock.calls.length === 1);

    // Nothing was opened into the frame: no open form was submitted, and the
    // refusal is remembered for the Instance exactly as the gateway's own
    // message would be.
    expect(onFrameRefused).toHaveBeenCalledWith("cinst_mail");
    expect(onFrameAllowed).not.toHaveBeenCalled();
    expect(submitted).toEqual([]);
    expect(embeddedRequests()).toHaveLength(1);
    expect(container.textContent).toContain("This app can't be opened here.");
    expect(container.querySelector("iframe")).toBeNull();
    // The fallback opens like the start pane: the App's icon and name above the
    // message, so the tab still says which App this is.
    const fallback = container.querySelector(".workspace-app-fallback")!;
    const icon = fallback.querySelector<HTMLElement>(".app-icon")!;
    expect(icon).toBeTruthy();
    expect(icon.style.width).toBe("56px");
    expect(icon.style.height).toBe("56px");
    expect(fallback.querySelector(".workspace-app-pane-name")?.textContent).toBe(
      "Mail",
    );
    const form = container.querySelector<HTMLFormElement>("form.workspace-browser-open")!;
    expect(form.getAttribute("action")).toBe(OPEN_ACTION);
    expect(form.getAttribute("target")).toBe("_blank");
  });

  it("frames an App the host has observed as frameable", async () => {
    answerEmbed({ mode: "app", frameable: true });
    const onFrameRefused = vi.fn();
    const onFrameAllowed = vi.fn();
    await render(
      <WorkspaceAppTab
        app={app()}
        embed="frame"
        running
        onFrameRefused={onFrameRefused}
        onFrameAllowed={onFrameAllowed}
      />,
    );
    await waitFor(() => submitted.length === 1);
    expect(embeddedRequests()).toHaveLength(1);
    expect(submitted[0].target).toBe(workspaceFrameName("cinst_mail"));
    expect(onFrameRefused).not.toHaveBeenCalled();
  });

  it("frames an App the host has never observed", async () => {
    answerEmbed({ mode: "app", frameable: null });
    await render(
      <WorkspaceAppTab
        app={app()}
        embed="frame"
        running
        onFrameRefused={() => {}}
        onFrameAllowed={() => {}}
      />,
    );
    await waitFor(() => submitted.length === 1);
    expect(embeddedRequests()).toHaveLength(1);
    expect(container.querySelector("iframe")).toBeTruthy();
  });

  it("frames a stored fallback again when a later answer admits the App", async () => {
    answerEmbed({ mode: "allow", frameable: true });
    const onFrameRefused = vi.fn();
    const onFrameAllowed = vi.fn();
    await render(
      <WorkspaceAppTab
        app={app()}
        embed="browser"
        running
        onFrameRefused={onFrameRefused}
        onFrameAllowed={onFrameAllowed}
      />,
    );
    await waitFor(() => submitted.length === 1);
    // The stored fallback is revisited: the newer answer clears it, the tab
    // frames, and the parent persists the cleared value.
    expect(embeddedRequests()).toHaveLength(1);
    expect(onFrameAllowed).toHaveBeenCalledWith("cinst_mail");
    expect(onFrameRefused).not.toHaveBeenCalled();
    expect(container.querySelector("iframe")).toBeTruthy();
    expect(container.textContent).not.toContain("This app can't be opened here.");
    expect(submitted[0].target).toBe(workspaceFrameName("cinst_mail"));
  });

  it("keeps a stored fallback when the host still cannot attest the App", async () => {
    answerEmbed({ mode: "app", frameable: false });
    const onFrameRefused = vi.fn();
    const onFrameAllowed = vi.fn();
    await render(
      <WorkspaceAppTab
        app={app()}
        embed="browser"
        running
        onFrameRefused={onFrameRefused}
        onFrameAllowed={onFrameAllowed}
      />,
    );
    await flush();
    expect(embeddedRequests()).toHaveLength(1);
    expect(onFrameAllowed).not.toHaveBeenCalled();
    expect(onFrameRefused).not.toHaveBeenCalled();
    expect(submitted).toEqual([]);
    expect(container.textContent).toContain("This app can't be opened here.");
  });

  it("frames as before when the question itself fails", async () => {
    fetchMock.mockRejectedValue(new TypeError("network"));
    const onFrameRefused = vi.fn();
    const onFrameAllowed = vi.fn();
    await render(
      <WorkspaceAppTab
        app={app()}
        embed="frame"
        running
        onFrameRefused={onFrameRefused}
        onFrameAllowed={onFrameAllowed}
      />,
    );
    await waitFor(() => submitted.length === 1);
    expect(embeddedRequests()).toHaveLength(1);
    expect(submitted[0].target).toBe(workspaceFrameName("cinst_mail"));
    expect(onFrameRefused).not.toHaveBeenCalled();
    expect(onFrameAllowed).not.toHaveBeenCalled();
  });
});

describe("workspace app tab — an address that may not be framed", () => {
  for (const [label, appUrl] of [
    ["missing", ""],
    ["not https", "http://mail.apps.example.invalid/"],
  ]) {
    it(`shows the browser fallback when the address is ${label}`, async () => {
      await render(
        <WorkspaceAppTab
          app={app({ app_url: appUrl })}
          embed="frame"
          running
          onFrameRefused={() => {}}
          onFrameAllowed={() => {}}
        />,
      );
      await flush();
      expect(fetchMock).not.toHaveBeenCalled();
      expect(submitted).toEqual([]);
      expect(iframe()).toBeNull();
      expect(container.textContent).toContain("This app can't be opened here.");
      const form = container.querySelector<HTMLFormElement>("form.workspace-browser-open")!;
      expect(form.getAttribute("action")).toBe(OPEN_ACTION);
      expect(form.getAttribute("target")).toBe("_blank");
    });
  }
});

describe("workspace app tab — a stopped app", () => {
  it("shows the app and a start button without asking or opening the host's page", async () => {
    await render(
      <WorkspaceAppTab
        app={app({ runtime_state: "sleeping" })}
        embed="frame"
        running={false}
        onFrameRefused={() => {}}
        onFrameAllowed={() => {}}
      />,
    );
    await flush();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(submitted).toEqual([]);
    expect(container.textContent).toContain("Mail");
    expect(button("Start and open")).toBeTruthy();
  });

  it("asks, then opens in the tab when the person asks to start", async () => {
    await render(
      <WorkspaceAppTab
        app={app({ runtime_state: "sleeping" })}
        embed="frame"
        running={false}
        onFrameRefused={() => {}}
        onFrameAllowed={() => {}}
      />,
    );
    await flush();
    expect(fetchMock).not.toHaveBeenCalled();
    await act(async () => button("Start and open").click());
    await waitFor(() => submitted.length === 1);
    expect(embeddedRequests()).toHaveLength(1);
    expect(submitted[0].getAttribute("action")).toBe(OPEN_ACTION);
    expect(submitted[0].target).toBe(workspaceFrameName("cinst_mail"));
  });
});

describe("workspace app tab — the host's messages", () => {
  async function renderRunning() {
    const onFrameRefused = vi.fn();
    const onFrameAllowed = vi.fn();
    await render(
      <WorkspaceAppTab
        app={app()}
        embed="frame"
        running
        onFrameRefused={onFrameRefused}
        onFrameAllowed={onFrameAllowed}
      />,
    );
    await waitFor(() => submitted.length === 1);
    return onFrameRefused;
  }

  it("ignores a message from another origin", async () => {
    const onFrameRefused = await renderRunning();
    await dispatch(
      postMessage(
        { type: "ato:frame-refused", instance_id: "cinst_mail" },
        { origin: "https://evil.example" },
      ),
    );
    expect(onFrameRefused).not.toHaveBeenCalled();
  });

  it("ignores a message that did not come from this tab's iframe", async () => {
    const onFrameRefused = await renderRunning();
    await dispatch(
      postMessage(
        { type: "ato:frame-refused", instance_id: "cinst_mail" },
        { source: window },
      ),
    );
    expect(onFrameRefused).not.toHaveBeenCalled();
  });

  it("ignores another instance and an unknown type", async () => {
    const onFrameRefused = await renderRunning();
    await dispatch(postMessage({ type: "ato:frame-refused", instance_id: "cinst_other" }));
    await dispatch(postMessage({ type: "ato:something-else", instance_id: "cinst_mail" }));
    await dispatch(postMessage("not an object"));
    expect(onFrameRefused).not.toHaveBeenCalled();
  });

  it("reports a refused frame for the Instance", async () => {
    const onFrameRefused = await renderRunning();
    await dispatch(postMessage({ type: "ato:frame-refused", instance_id: "cinst_mail" }));
    expect(onFrameRefused).toHaveBeenCalledWith("cinst_mail");
  });

  it("re-opens once with a fresh open page for a lost app session", async () => {
    const onFrameRefused = await renderRunning();
    expect(submitted).toHaveLength(1);
    await dispatch(
      postMessage({ type: "ato:app-session-required", instance_id: "cinst_mail" }),
    );
    await waitFor(() => submitted.length === 2);
    // The retry is the same same-origin form, submitted again: the host issues
    // a new ticket for the page it answers with.
    expect(submitted[1]).toBe(submitted[0]);
    expect(submitted[1].getAttribute("action")).toBe(OPEN_ACTION);
    expect(submitted[1].target).toBe(workspaceFrameName("cinst_mail"));
    expect(submitted[1].querySelectorAll("input")).toHaveLength(0);
    expect(onFrameRefused).not.toHaveBeenCalled();
  });

  it("falls back for the visit when the session is required twice", async () => {
    await renderRunning();
    await dispatch(
      postMessage({ type: "ato:app-session-required", instance_id: "cinst_mail" }),
    );
    await waitFor(() => submitted.length === 2);
    await dispatch(
      postMessage({ type: "ato:app-session-required", instance_id: "cinst_mail" }),
    );
    await waitFor(() => container.textContent!.includes("This app can't be opened here."));
    expect(container.textContent).toContain("This app can't be opened here.");
    expect(button("Open in browser")).toBeTruthy();
    // Not remembered for the Instance: this is a fallback for the visit.
    expect(localStorage.length).toBe(0);
  });

  it("does not keep a refused Instance in a frame", async () => {
    await render(
      <WorkspaceAppTab
        app={app()}
        embed="browser"
        running
        onFrameRefused={() => {}}
        onFrameAllowed={() => {}}
      />,
    );
    await flush();
    // Selecting it again shows the browser fallback directly: no open, no
    // frame. The host is still asked (an administrator may have switched it).
    expect(embeddedRequests()).toHaveLength(1);
    expect(submitted).toEqual([]);
    expect(container.textContent).toContain("This app can't be opened here.");
    const form = container.querySelector<HTMLFormElement>("form.workspace-browser-open")!;
    expect(form.getAttribute("action")).toBe(OPEN_ACTION);
    expect(form.getAttribute("target")).toBe("_blank");
    expect(form.getAttribute("rel")).toContain("noopener");
    expect(container.querySelector("iframe")).toBeNull();
  });
});
