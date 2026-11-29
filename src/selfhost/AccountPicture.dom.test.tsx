// @vitest-environment jsdom
//
// The self-hosted person's account picture. Settings -> Account shows the
// hosted picture editor for every signed-in person; its upload and removal go
// to THIS installation's /v1/account/image (same origin, its own cookie
// session), and the header follows the refreshed session with no reload.
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The account client loads better-auth's client for passkeys and sign-in; the
// screens under test never use either, and the real module would reach the
// network on import.
const client = vi.hoisted(() => ({
  passkey: { listUserPasskeys: vi.fn(), deletePasskey: vi.fn(), addPasskey: vi.fn() },
  signIn: { email: vi.fn(), emailOtp: vi.fn() },
  emailOtp: { sendVerificationOtp: vi.fn() },
}));
vi.mock("@/auth/accountAuthClient", () => ({ accountAuthClient: client }));

import App from "@/App";
import { hasCapability } from "@/app/connection";
import { coreExtensions } from "@/app/extensions/core";
import { installExtensions } from "@/app/extensions/registry";
import { selfhostExtensions } from "./SelfhostApp";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

class FakeIntersectionObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
}

class MemoryStorage implements Storage {
  private readonly values = new Map<string, string>();
  get length() {
    return this.values.size;
  }
  clear() {
    this.values.clear();
  }
  getItem(key: string) {
    return this.values.get(key) ?? null;
  }
  key(index: number) {
    return Array.from(this.values.keys())[index] ?? null;
  }
  removeItem(key: string) {
    this.values.delete(key);
  }
  setItem(key: string, value: string) {
    this.values.set(key, String(value));
  }
}

type Reply = {
  ok: boolean;
  status?: number;
  json?: () => Promise<unknown>;
};
const json = (body: unknown): Reply => ({ ok: true, status: 200, json: async () => body });

/** What the self-hosted session names the person while they have a picture. */
const IMAGE = "/v1/account/image/u1";
let picture: string | null = null;
const requests: { url: string; init?: RequestInit }[] = [];

/** Answers the two requests this screen makes: the session, and the picture. */
function serve(): void {
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    requests.push({ url, init });
    const path = new URL(url, window.location.origin).pathname;
    if (path === "/api/auth/get-session") {
      return json({
        user: {
          id: "u1",
          email: "owner@example.invalid",
          name: "Owner",
          image: picture,
        },
        session: { expiresAt: null },
      });
    }
    if (path === "/v1/account/image" && init?.method === "PUT") {
      // The contract: PUT the bytes, answer with the URL the session now uses.
      picture = window.location.origin + IMAGE;
      return json({ image: picture });
    }
    if (path === "/v1/account/image" && init?.method === "DELETE") {
      picture = null;
      return json({});
    }
    return { ok: false, status: 404, json: async () => ({}) };
  }));
}

let container: HTMLDivElement;
let root: Root | null = null;

async function flush(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
}

async function waitFor(check: () => boolean, timeoutMs = 3000): Promise<void> {
  const started = Date.now();
  while (!check()) {
    if (Date.now() - started > timeoutMs) throw new Error("timed out waiting for the screen");
    await flush();
  }
}

async function render(path: string): Promise<void> {
  window.history.replaceState(null, "", path);
  container = document.createElement("div");
  document.body.appendChild(container);
  await act(async () => {
    root = createRoot(container);
    root.render(createElement(App));
  });
  await flush();
}

/** The hidden picker the editor's "Upload picture" button opens. */
function picker(): HTMLInputElement {
  const input = container.querySelector<HTMLInputElement>(
    '.account-picture-editor input[type="file"]',
  );
  if (!input) throw new Error("no picture picker");
  return input;
}

/** A GIF under the editor's limit uploads directly: no crop dialog in jsdom. */
async function choose(): Promise<void> {
  const file = new File(["GIF89a"], "avatar.gif", { type: "image/gif" });
  await act(async () => {
    Object.defineProperty(picker(), "files", { configurable: true, value: [file] });
    picker().dispatchEvent(new Event("change", { bubbles: true }));
  });
}

function avatarButton(): HTMLButtonElement {
  const button = container.querySelector<HTMLButtonElement>(".gallery-avatar-btn");
  if (!button) throw new Error("no account avatar");
  return button;
}

async function clickButton(text: string): Promise<void> {
  const button = Array.from(container.querySelectorAll("button")).find(
    (element) => element.textContent?.trim() === text,
  );
  if (!button) throw new Error("no button " + text);
  await act(async () => button.click());
}

beforeEach(() => {
  picture = null;
  requests.length = 0;
  vi.stubGlobal("localStorage", new MemoryStorage());
  vi.stubGlobal("sessionStorage", new MemoryStorage());
  localStorage.clear();
  sessionStorage.clear();
  vi.stubGlobal("IntersectionObserver", FakeIntersectionObserver);
  vi.stubEnv("VITE_ATO_DISTRIBUTION", "selfhost");
  installExtensions(coreExtensions, selfhostExtensions([]));
  client.passkey.listUserPasskeys.mockResolvedValue({ data: [], error: null });
});

afterEach(async () => {
  await act(async () => {
    root?.unmount();
  });
  container?.remove();
  root = null;
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  window.history.replaceState(null, "", "/");
});

describe("self-hosted account picture", () => {
  it("shows the hosted picture editor on Settings -> Account for any signed-in person", async () => {
    serve();
    await render("/settings/profile");
    await waitFor(() => container.querySelector(".account-picture-editor") !== null);

    // The installation serves the picture route, so the editor is offered.
    expect(hasCapability("account_image")).toBe(true);
    expect(container.querySelector(".account-picture-editor")).not.toBeNull();
    expect(container.textContent).toContain("Profile picture");
    expect(
      Array.from(container.querySelectorAll("button")).map((button) =>
        button.textContent?.trim(),
      ),
    ).toContain("Upload picture");
    // The session's identity is still shown beside it.
    expect(container.textContent).toContain("owner@example.invalid");
  });

  it("uploads to this host's /v1/account/image and shows the picture everywhere", async () => {
    serve();
    await render("/settings/profile");
    await waitFor(() => container.querySelector(".account-picture-editor") !== null);
    // No picture yet: the header draws the initial.
    expect(avatarButton().querySelector("img")).toBeNull();
    expect(avatarButton().textContent).toBe("O");

    await choose();
    await waitFor(() => avatarButton().querySelector("img") !== null);

    // The request went to the installation itself, with its cookie session.
    const put = requests.find((entry) => entry.init?.method === "PUT");
    expect(put).toBeDefined();
    const putUrl = new URL(put!.url, window.location.origin);
    expect(putUrl.origin).toBe(window.location.origin);
    expect(putUrl.pathname).toBe("/v1/account/image");
    expect(put!.init!.credentials).toBe("include");
    expect(
      (put!.init!.headers as Record<string, string>)["Content-Type"],
    ).toBe("image/gif");
    expect((put!.init!.body as File).type).toBe("image/gif");
    // Nothing escaped to the hosted API.
    expect(requests.every((entry) => !entry.url.includes("api.ato.run"))).toBe(true);

    // The editor, the header avatar and the account menu all read the returned
    // image: the session was re-read, not a local preview.
    expect(
      container.querySelector(".account-picture-preview img")?.getAttribute("src"),
    ).toBe(picture);
    expect(avatarButton().querySelector("img")?.getAttribute("src")).toBe(picture);
    await act(async () => avatarButton().click());
    await waitFor(() => container.querySelector(".account-menu-identity-avatar img") !== null);
    expect(
      container
        .querySelector(".account-menu-identity-avatar img")
        ?.getAttribute("src"),
    ).toBe(picture);
  });

  it("removes the picture and falls back to the initials", async () => {
    serve();
    picture = window.location.origin + IMAGE;
    await render("/settings/profile");
    await waitFor(() => container.querySelector(".account-picture-editor") !== null);
    await waitFor(() => avatarButton().querySelector("img") !== null);

    await clickButton("Remove");
    await waitFor(() => avatarButton().querySelector("img") === null);

    const remove = requests.find((entry) => entry.init?.method === "DELETE");
    expect(remove).toBeDefined();
    const removeUrl = new URL(remove!.url, window.location.origin);
    expect(removeUrl.origin).toBe(window.location.origin);
    expect(removeUrl.pathname).toBe("/v1/account/image");
    expect(remove!.init!.credentials).toBe("include");

    // The editor and the header both drop back to the person's initial.
    expect(container.querySelector(".account-picture-preview img")).toBeNull();
    expect(
      container
        .querySelector(".account-picture-preview span")
        ?.getAttribute("aria-label"),
    ).toBe("Default profile picture");
    expect(container.querySelector(".account-picture-preview")?.textContent).toBe("O");
    expect(avatarButton().querySelector("img")).toBeNull();
    expect(avatarButton().textContent).toBe("O");
  });
});
