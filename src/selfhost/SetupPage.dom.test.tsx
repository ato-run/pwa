// @vitest-environment jsdom
//
// The page an administrator's one-time setup link opens. The contract: the
// code comes from the fragment and leaves the address bar before any request;
// the exchange signs the account in; the password step is required because the
// code is one-time; and neither secret may reach the URL or storage.
import { act } from "react-dom/test-utils";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import SetupPage from "./SetupPage";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const host = document.createElement("div");
const root = createRoot(host);
const fetchMock = vi.fn();
vi.stubGlobal("fetch", fetchMock);

/** What the CLI mints: 32 random bytes, base64url without padding. */
const CODE = "B".repeat(43);
const EMAIL = "owner@example.invalid";
/** 21 characters: above the API's 12-character minimum. */
const PASSWORD = "correct-horse-battery";

type Reply = { ok: boolean; status?: number; json?: () => Promise<unknown> };
const json = (body: unknown): Reply => ({ ok: true, status: 200, json: async () => body });
const setupAnswer = (): Reply => json({
  token: "ignored",
  expires_at: "2026-12-01T00:00:00.000Z",
  account: { id: "acc_1", email: EMAIL },
});
const meAnswer = (): Reply => json({ account: { email: EMAIL, name: "Ada Lovelace", title: "Engineer" } });
const invalidCode = (): Reply => ({ ok: false, status: 400, json: async () => ({ error: "invalid_setup_code" }) });

/** Every request the page made, with the address bar at the moment it made it. */
const hashesAtRequest: string[] = [];

function serve(options: { setup?: Reply; me?: Reply } = {}): void {
  fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
    const url = String(input);
    hashesAtRequest.push(window.location.hash);
    if (url === "/v1/selfhost/auth/setup") return options.setup ?? setupAnswer();
    if (url === "/v1/selfhost/me") return options.me ?? meAnswer();
    if (url === "/v1/selfhost/me/password") return json({});
    throw new Error(`Unexpected fetch: ${url}`);
  });
}

async function flush() {
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)); });
}

async function waitFor(check: () => boolean, timeoutMs = 2000) {
  const started = Date.now();
  while (!check()) {
    if (Date.now() - started > timeoutMs) throw new Error("timed out waiting for the page");
    await flush();
  }
}

/** Open the page the way the CLI's link does, with the code in the fragment. */
async function open(hash = "") {
  window.history.replaceState(null, "", "/setup" + hash);
  await act(async () => { root.render(<SetupPage />); });
  await flush();
}

const title = () => host.querySelector("h1")?.textContent;
const alert = () => host.querySelector("[role=alert]")?.textContent;
const field = (name: string) => host.querySelector<HTMLInputElement>(`input[name=${name}]`);
const button = (label: string) =>
  [...host.querySelectorAll("button")].find(item => item.textContent === label) as HTMLButtonElement | undefined;

async function type(name: string, value: string) {
  await act(async () => {
    const input = field(name)!;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

async function submit() {
  await act(async () => {
    host.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  });
  await flush();
}

const callsTo = (path: string) => fetchMock.mock.calls.filter(call => String(call[0]) === path);
const passwordPosts = () => callsTo("/v1/selfhost/me/password");

/** Every key and value a storage holds, so a secret cannot hide in either. */
function storageText(storage: Storage): string {
  const parts: string[] = [];
  for (let index = 0; index < storage.length; index += 1) {
    const key = storage.key(index)!;
    parts.push(key, storage.getItem(key) ?? "");
  }
  return parts.join("\n");
}

/** The exchange has already been answered; this walks to the password form. */
async function reachPasswordStep() {
  serve();
  await open("#code=" + CODE);
  await waitFor(() => title() === "Set a password");
}

afterEach(() => {
  act(() => root.render(null));
  vi.clearAllMocks();
  hashesAtRequest.length = 0;
  localStorage.clear();
  sessionStorage.clear();
  window.history.replaceState(null, "", "/");
});

describe("self-hosted setup page", () => {
  it("exchanges the fragment code after taking it out of the address bar", async () => {
    serve();
    await open("#code=" + CODE);

    // The fragment is the only place the code may live: the address bar is
    // rewritten before the request, and the request sees no fragment.
    expect(window.location.hash).toBe("");
    expect(window.location.pathname).toBe("/setup");
    expect(hashesAtRequest.length).toBeGreaterThan(0);
    expect(hashesAtRequest.every(hash => hash === "")).toBe(true);
    expect(callsTo("/v1/selfhost/auth/setup")).toHaveLength(1);
    expect(callsTo("/v1/selfhost/auth/setup")[0][1]).toEqual({
      method: "POST",
      credentials: "same-origin",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ code: CODE, session_label: "Browser" }),
    });

    // The exchange signed the account in: its identity is on screen and the
    // password step is the only way forward.
    await waitFor(() => title() === "Set a password");
    expect(host.textContent).toContain(EMAIL);
    expect(host.textContent).toContain("Ada Lovelace");
    expect(host.textContent).toContain("Engineer");
  });

  it("takes a code typed by hand, with one input and a submit button", async () => {
    serve();
    await open();
    expect(title()).toBe("Set up your account");
    expect(host.querySelectorAll("input")).toHaveLength(1);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(button("Continue")?.disabled).toBe(true);

    await type("code", CODE);
    expect(button("Continue")?.disabled).toBe(false);
    await submit();

    expect(callsTo("/v1/selfhost/auth/setup")[0][1].body)
      .toBe(JSON.stringify({ code: CODE, session_label: "Browser" }));
    await waitFor(() => title() === "Set a password");
    expect(host.textContent).toContain(EMAIL);
  });

  it("says an invalid or expired code, and leaves the input for another", async () => {
    serve({ setup: invalidCode() });
    await open("#code=" + CODE);

    await waitFor(() => alert() !== undefined);
    expect(alert()).toBe("This setup code is invalid or has expired. Ask your administrator for a new one.");
    expect(title()).toBe("Set up your account");
    expect(host.querySelectorAll("input")).toHaveLength(1);
    expect(button("Continue")).toBeTruthy();
    expect(callsTo("/v1/selfhost/me")).toHaveLength(0);
  });

  it("never puts the code in the address bar or in storage", async () => {
    serve();
    await open("#code=" + encodeURIComponent(CODE));
    await waitFor(() => title() === "Set a password");

    expect(window.location.href).not.toContain(CODE);
    expect(JSON.stringify(window.history.state)).not.toContain(CODE);
    expect(storageText(localStorage)).not.toContain(CODE);
    expect(storageText(sessionStorage)).not.toContain(CODE);
  });

  it("blocks a password that is too short or does not match, without asking the API", async () => {
    await reachPasswordStep();

    await type("new_password", "too-short");
    await type("confirm_password", "too-short");
    await submit();
    expect(passwordPosts()).toHaveLength(0);
    expect(alert()).toBe("Use 12 to 128 characters.");

    await type("new_password", PASSWORD);
    await type("confirm_password", PASSWORD + "!");
    await submit();
    expect(passwordPosts()).toHaveLength(0);
    expect(alert()).toBe("The passwords do not match.");
  });

  it("offers no way to skip the password", async () => {
    await reachPasswordStep();
    expect([...host.querySelectorAll("button")].map(item => item.textContent)).toEqual(["Set password"]);
  });

  it("posts the password and opens the Library", async () => {
    serve();
    // jsdom's window.location is unforgeable; the window binding is the seam,
    // so forward everything except location to the real window.
    const assign = vi.fn();
    const location = { hash: "#code=" + CODE, pathname: "/setup", search: "", assign };
    const original = window;
    vi.stubGlobal("window", new Proxy(original, {
      get(target, property, receiver) {
        if (property === "location") return location;
        return Reflect.get(target, property, receiver);
      },
    }));
    try {
      await open();
      await waitFor(() => title() === "Set a password");
      await type("new_password", PASSWORD);
      await type("confirm_password", PASSWORD);
      await submit();

      expect(passwordPosts()).toHaveLength(1);
      expect(passwordPosts()[0][1]).toEqual({
        method: "POST",
        credentials: "same-origin",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ new_password: PASSWORD }),
      });
      expect(assign).toHaveBeenCalledWith("/");
      expect(alert()).toBeUndefined();
      // The password never reaches the URL or storage either.
      expect(storageText(localStorage)).not.toContain(PASSWORD);
      expect(storageText(sessionStorage)).not.toContain(PASSWORD);
    } finally {
      vi.stubGlobal("window", original);
    }
  });

  it("keeps the code in memory to try again when the request fails", async () => {
    fetchMock.mockRejectedValueOnce(new Error("offline"));
    serve();
    await open("#code=" + CODE);

    await waitFor(() => alert() !== undefined);
    expect(alert()).toBe("Could not complete setup. Try again.");
    // The fragment is gone, but the person can retry without finding it again.
    await act(async () => { button("Try again")!.click(); });
    await flush();
    await waitFor(() => title() === "Set a password");
  });
});
