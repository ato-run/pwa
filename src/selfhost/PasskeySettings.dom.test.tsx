// @vitest-environment jsdom
import { act } from "react-dom/test-utils";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";

const client = vi.hoisted(() => ({
  passkey: {
    listUserPasskeys: vi.fn(),
    deletePasskey: vi.fn(),
    addPasskey: vi.fn(),
  },
}));
vi.mock("@/auth/accountAuthClient", () => ({ accountAuthClient: client }));
import PasskeySettings from "./PasskeySettings";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const host = document.createElement("div");
const root = createRoot(host);
const fetchMock = vi.fn();
vi.stubGlobal("fetch", fetchMock);

// WebAuthn is available unless a test says otherwise; jsdom implements none of it.
Object.defineProperty(window, "isSecureContext", { configurable: true, value: true });
Object.defineProperty(navigator, "credentials", {
  configurable: true,
  value: { get: () => null, create: () => null },
});
vi.stubGlobal("PublicKeyCredential", function PublicKeyCredential() {});

type Reply = { ok: boolean; status?: number; json?: () => Promise<unknown> };
const json = (body: unknown): Reply => ({ ok: true, status: 200, json: async () => body });

/** Answers the installation's method list; the passkey calls are mocked apart. */
function serve(methods: string[]): void {
  fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url === "/v1/selfhost/auth") return json({ methods });
    throw new Error(`Unexpected fetch: ${url}`);
  });
}

async function flush() {
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)); });
}

async function render() {
  await act(async () => { root.render(<PasskeySettings />); });
  await flush();
}

const button = (label: string) => [...host.querySelectorAll("button")].find(item => item.textContent === label);

async function click(label: string) {
  await act(async () => { button(label)!.click(); });
  await flush();
}

const created = new Date("2026-01-02T12:00:00.000Z");
const unnamedCreated = new Date("2026-02-03T12:00:00.000Z");
const named = { id: "pk-1", name: "Laptop", createdAt: created };

function listed(passkeys: unknown[]): void {
  client.passkey.listUserPasskeys.mockResolvedValue({ data: passkeys, error: null });
}

afterEach(() => {
  act(() => root.render(null));
  fetchMock.mockReset();
  client.passkey.listUserPasskeys.mockReset();
  client.passkey.deletePasskey.mockReset();
  client.passkey.addPasskey.mockReset();
});

describe("self-hosted passkey settings", () => {
  it("stays out of the Account page when the host did not enable passkeys", async () => {
    serve(["password"]);
    await render();
    expect(fetchMock).toHaveBeenCalledWith("/v1/selfhost/auth", expect.objectContaining({ credentials: "same-origin" }));
    expect(host.querySelector("h2")).toBeNull();
    expect(host.textContent).toBe("");
    expect(client.passkey.listUserPasskeys).not.toHaveBeenCalled();
  });

  it("lists the stored passkeys, naming an unnamed one by its creation date", async () => {
    serve(["passkey"]);
    listed([named, { id: "pk-2", createdAt: unnamedCreated }]);
    await render();
    expect(host.querySelector("h2")?.textContent).toBe("Passkeys");
    expect(host.textContent).toContain("Laptop");
    expect(host.textContent).toContain(unnamedCreated.toLocaleDateString("en"));
    expect(host.textContent).not.toContain("No passkeys yet.");
  });

  it("shows the empty state when no passkey is stored", async () => {
    serve(["passkey"]);
    listed([]);
    await render();
    expect(host.textContent).toContain("No passkeys yet.");
  });

  it("confirms before deleting, then deletes the passkey and reloads the list", async () => {
    serve(["passkey"]);
    listed([named]);
    client.passkey.deletePasskey.mockResolvedValue({ data: { status: true }, error: null });
    await render();

    await click("Remove");
    expect(client.passkey.deletePasskey).not.toHaveBeenCalled();
    expect(button("Remove passkey")).toBeTruthy();
    expect(button("Cancel")).toBeTruthy();

    await click("Cancel");
    expect(button("Remove passkey")).toBeUndefined();

    await click("Remove");
    await click("Remove passkey");
    expect(client.passkey.deletePasskey).toHaveBeenCalledWith({ id: "pk-1" });
    expect(client.passkey.listUserPasskeys).toHaveBeenCalledTimes(2);
  });

  it("asks the person to sign in again when the session is too old to remove", async () => {
    serve(["passkey"]);
    listed([named]);
    client.passkey.deletePasskey.mockResolvedValue({ data: null, error: { status: 403, statusText: "Forbidden" } });
    await render();

    await click("Remove");
    await click("Remove passkey");
    expect(host.querySelector("[role=alert]")?.textContent).toBe("For your security, sign in again before changing passkeys.");
    expect(client.passkey.listUserPasskeys).toHaveBeenCalledOnce();
  });

  it("adds a passkey through the registration hook and reloads the list", async () => {
    serve(["passkey"]);
    listed([]);
    let finish: (value: unknown) => void = () => {};
    client.passkey.addPasskey.mockReturnValue(new Promise(resolve => { finish = resolve; }));
    await render();

    await act(async () => { button("Add passkey")!.click(); });
    expect(button("Waiting for passkey…")).toBeTruthy();

    await act(async () => { finish({ data: { id: "pk-new" }, error: null }); });
    await flush();
    expect(client.passkey.addPasskey).toHaveBeenCalledOnce();
    expect(client.passkey.listUserPasskeys).toHaveBeenCalledTimes(2);
  });

  it("asks the person to sign in again when the session is too old to add", async () => {
    serve(["passkey"]);
    listed([]);
    client.passkey.addPasskey.mockResolvedValue({ data: null, error: { status: 403, statusText: "Forbidden" } });
    await render();

    await click("Add passkey");
    expect(host.querySelector("[role=alert]")?.textContent).toBe("For your security, sign in again before changing passkeys.");
  });

  it("says when this browser cannot create passkeys", async () => {
    serve(["passkey"]);
    listed([named]);
    Object.defineProperty(window, "isSecureContext", { configurable: true, value: false });
    try {
      await render();
      expect(button("Add passkey")).toBeUndefined();
      expect(host.textContent).toContain("This browser does not support passkeys.");
    } finally {
      Object.defineProperty(window, "isSecureContext", { configurable: true, value: true });
    }
  });
});
