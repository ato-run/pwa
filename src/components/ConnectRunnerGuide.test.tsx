// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { act } from "react";
import { RunnersApiClient } from "../api/runnersClient";
import ConnectRunnerGuide from "./ConnectRunnerGuide";

const BASE = "https://api.test.run";
const TOKEN = "ato_enr_one-time-SECRET";
const EXPIRES = "2026-11-03T00:22:15.000Z";

let container: HTMLDivElement;
let root: Root | null = null;

beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
});

afterEach(() => {
  act(() => {
    root?.unmount();
  });
  container.remove();
  delete (window as { __ATO_DESKTOP__?: unknown }).__ATO_DESKTOP__;
});

function json(status: number, body: unknown): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: () => Promise.resolve(body),
  } as Response;
}

/** A client whose only job is the attach-enrollment contract of the Runner API. */
function mockClient() {
  const calls: string[] = [];
  const fetchImpl = vi.fn().mockImplementation((url: string) => {
    const u = String(url);
    calls.push(u);
    if (u.endsWith("/v1/runners/attach-enrollments")) {
      return Promise.resolve(
        json(201, {
          enrollment_id: "enr_1",
          enrollment_token: TOKEN,
          expires_at: EXPIRES,
          protocol_versions: ["ato.compute/1"],
        }),
      );
    }
    if (u.endsWith("/v1/runners/attach-enrollments/enr_1/revoke")) {
      return Promise.resolve(json(200, { ok: true }));
    }
    return Promise.resolve(json(404, { error: "not_found" }));
  });
  return { client: new RunnersApiClient({ baseUrl: BASE, fetchImpl }), calls };
}

async function render(client = mockClient().client) {
  await act(async () => {
    root = createRoot(container);
    root.render(createElement(ConnectRunnerGuide, { client }));
  });
}

function text() {
  return container.textContent ?? "";
}

function buttons() {
  return Array.from(container.querySelectorAll("button"));
}

function button(label: string) {
  return buttons().find((b) => b.textContent === label) ?? null;
}

async function click(label: string) {
  const target = button(label);
  expect(target, `button "${label}"`).toBeTruthy();
  await act(async () => {
    target!.click();
  });
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 5));
  });
}

describe("ConnectRunnerGuide", () => {
  it("current guide: attach-enrollments + worker, never the retired runner commands", async () => {
    await render();
    const page = text();
    // The retired device-code commands must not be suggested anywhere.
    expect(page).not.toContain("ato runner login");
    expect(page).not.toContain("ato runner serve");
    expect(page).not.toContain("--public-base-url");
    // The current flow is the Connected Realization Worker enrolled with a code.
    expect(page).toContain("ato-connected-realization-worker");
    expect(page).toContain("cargo install");
    expect(page).toContain("doctor");
    // Enrollment codes expire and can be revoked.
    expect(page).toContain("10 minutes");
    expect(page).toContain("revoked");
    // Connected Runner is account-based: never the local runtime control plane.
    expect(page).not.toContain("/v1/runtime");
  });

  it("has a copy button for each shown command", async () => {
    await render();
    const copyButtons = buttons().filter((b) => b.textContent === "Copy");
    expect(copyButtons.length).toBe(4);
  });

  it("mints a single-use code, shows its expiry, and never logs or persists the token", async () => {
    const { client, calls } = mockClient();
    const spies = (["log", "info", "debug", "warn", "error"] as const).map((level) =>
      vi.spyOn(console, level),
    );
    await render(client);
    expect(text()).not.toContain(TOKEN);

    await click("Create enrollment code");

    const input = container.querySelector<HTMLInputElement>("#runner-enrollment-token");
    expect(input?.value).toBe(TOKEN);
    const expiry = new Date(EXPIRES).toLocaleTimeString([], {
      hour: "2-digit",
      minute: "2-digit",
    });
    expect(text()).toContain(expiry);
    expect(text()).toContain("shown only once");
    // The one-time token travels in the response body only: not in a URL.
    for (const url of calls) expect(url).not.toContain(TOKEN);
    for (const spy of spies) {
      for (const args of spy.mock.calls) {
        expect(args.map(String).join(" ")).not.toContain(TOKEN);
      }
      spy.mockRestore();
    }
    const stored: string[] = [];
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const key = window.localStorage.key(i) ?? "";
      stored.push(key, window.localStorage.getItem(key) ?? "");
    }
    for (let i = 0; i < window.sessionStorage.length; i += 1) {
      const key = window.sessionStorage.key(i) ?? "";
      stored.push(key, window.sessionStorage.getItem(key) ?? "");
    }
    expect(stored.join("\n")).not.toContain(TOKEN);
    expect(window.location.href).not.toContain(TOKEN);
  });

  it("revokes the unspent code and drops it from the page", async () => {
    const { client, calls } = mockClient();
    await render(client);
    await click("Create enrollment code");
    const issued = container.querySelector<HTMLInputElement>("#runner-enrollment-token");
    expect(issued?.value).toBe(TOKEN);

    await click("Revoke code");

    expect(calls.some((u) => u.endsWith("/v1/runners/attach-enrollments/enr_1/revoke"))).toBe(true);
    expect(container.querySelector("#runner-enrollment-token")).toBeNull();
    expect(text()).toContain("Code revoked");
  });

  it("in Ato Desktop, shows native register/start/stop instead of CLI steps", async () => {
    (window as { __ATO_DESKTOP__?: unknown }).__ATO_DESKTOP__ = {
      version: "0.7.0",
      platform: "macos",
    };
    await render();
    const labels = buttons().map((b) => b.textContent);
    expect(labels).toContain("Register this device");
    expect(labels).toContain("Start runner");
    expect(labels).toContain("Stop runner");
    // The copy-paste enrollment flow must not be shown in the desktop affordance.
    expect(text()).not.toContain("ato-connected-realization-worker");
    expect(text()).not.toContain("ato runner login");
  });
});
