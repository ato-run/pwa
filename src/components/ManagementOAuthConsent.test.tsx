import {
  getMcpPermission,
  listMcpPermissions,
  saveMcpPermission,
} from "../api/mcpPermissionsClient";
vi.mock("../api/mcpPermissionsClient", async (original) => ({
  ...(await original<typeof import("../api/mcpPermissionsClient")>()),
  getMcpPermission: vi.fn(),
  listMcpPermissions: vi.fn(),
  saveMcpPermission: vi.fn(),
}));
// @vitest-environment jsdom
import { beforeEach, afterEach, describe, it, expect, vi } from "vitest";
import { act, createElement, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import ManagementOAuthConsent from "./ManagementOAuthConsent";
import ConnectedMcpApps from "./ConnectedMcpApps";
import { installExtensions } from "@/app/extensions/registry";
import { setLocale } from "@/i18n/locale";
import {
  getConsentRequest,
  decideConsent,
  listMcpConnections,
  revokeMcpConnection,
  ManagementOAuthError,
} from "../api/managementOAuthClient";
vi.mock("../api/managementOAuthClient", async (original) => ({
  ...(await original<typeof import("../api/managementOAuthClient")>()),
  getConsentRequest: vi.fn(),
  decideConsent: vi.fn(),
  listMcpConnections: vi.fn(),
  revokeMcpConnection: vi.fn(),
}));
let container: HTMLDivElement, root: Root;
const navigate = vi.fn();
beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(listMcpPermissions).mockResolvedValue({ instances: [] });
  window.history.replaceState({}, "", "/oauth/authorize?request_id=request");
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  vi.mocked(getConsentRequest).mockResolvedValue({
    client_name: "Claude Code",
    redirect_origin: "http://localhost:3333",
    scopes: ["apps:read", "apps:write", "apps:delete"],
    csrf_token: "csrf",
    expires_at: 123,
    account_email: "alice@example.test",
  });
});
afterEach(async () => {
  act(() => root.unmount());
  await setLocale("en", false);
  installExtensions();
  container.remove();
});
async function mount(
  component: ReactElement = createElement(ManagementOAuthConsent, { navigate }),
) {
  await act(async () => root.render(component));
}
function button(text: string) {
  return [...container.querySelectorAll("button")].find((b) =>
    b.textContent?.includes(text),
  )!;
}
describe("deployment identity", () => {
  it("keeps the hosted product name and eyebrow unchanged", async () => {
    installExtensions({ labels: { siteName: "ato.run" } });
    await mount();
    expect(container.querySelector(".mcp-consent-brand")?.textContent).toBe(
      "ato.run",
    );
    expect(container.querySelector(".settings-eyebrow")?.textContent).toBe(
      "ATO.RUN ACCOUNT",
    );
  });

  it("names a self-hosted installation instead of ato.run, in the reader's language", async () => {
    installExtensions({ labels: { siteName: "Acme Cloud" } });
    await mount();
    expect(container.querySelector(".mcp-consent-brand")?.textContent).toBe(
      "Acme Cloud",
    );
    expect(container.querySelector(".settings-eyebrow")?.textContent).toBe(
      "Acme Cloud account",
    );
    expect(container.textContent).not.toContain("ATO.RUN");

    await act(async () => {
      await setLocale("ja", false);
    });
    expect(container.querySelector(".settings-eyebrow")?.textContent).toBe(
      "Acme Cloud のアカウント",
    );
  });
});

describe("Management OAuth screens", () => {
  it("shows account, client and callback; deletion requires an explicit choice", async () => {
    await mount();
    expect(container.textContent).toContain("Claude Code");
    expect(container.textContent).toContain("alice@example.test");
    expect(container.textContent).toContain("http://localhost:3333");
    const inputs = [
      ...container.querySelectorAll<HTMLInputElement>('input[type="checkbox"]'),
    ];
    expect(inputs.map((i) => i.checked)).toEqual([true, true, false]);
    expect(container.textContent).toContain(
      "You can connect now and set each app’s permissions",
    );
    await act(async () => inputs[2].click());
    expect(inputs[2].checked).toBe(true);
  });

  it("keeps Discover publication off until the owner selects it", async () => {
    vi.mocked(getConsentRequest).mockResolvedValue({
      client_name: "Claude Code",
      redirect_origin: "http://localhost:3333",
      scopes: ["apps:read", "apps:write", "apps:publish"],
      csrf_token: "csrf",
      expires_at: 123,
      account_email: "alice@example.test",
    });
    vi.mocked(decideConsent).mockRejectedValue(new ManagementOAuthError(404));
    await mount();
    expect(container.textContent).toContain("Publish apps to Discover under your account");
    const inputs = [
      ...container.querySelectorAll<HTMLInputElement>('input[type="checkbox"]'),
    ];
    expect(inputs.map((i) => i.checked)).toEqual([true, true, false]);
    await act(async () => button("Connect").click());
    expect(decideConsent).toHaveBeenCalledWith("request", true, ["apps:read", "apps:write"], "csrf", []);
  });

  it("localizes consent descriptions while keeping scope identifiers and decisions intact", async () => {
    await setLocale("ja", false);
    await mount();
    expect(container.textContent).toContain("アプリの作成とソースの更新");
    expect(container.textContent).not.toContain("Create apps and update their source");
    expect([...container.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')].map(input => input.checked)).toEqual([true, true, false]);
    expect(decideConsent).not.toHaveBeenCalled();
  });

  it("preserves unknown scope identifiers even when they match an object prototype member", async () => {
    await setLocale("ja", false);
    const request = await vi.mocked(getConsentRequest).getMockImplementation()!("request");
    vi.mocked(getConsentRequest).mockResolvedValue({ ...request, scopes: ["toString"] as never });
    await mount();
    expect(container.querySelector("fieldset")?.textContent).toContain("toString");
    expect(decideConsent).not.toHaveBeenCalled();
  });

  it.each([
    { revoked_at: null, expires_at: 9999999999, active: true },
    { revoked_at: null, expires_at: 1, active: false },
    { revoked_at: 1, expires_at: 9999999999, active: false },
  ])("keeps Japanese disconnect visibility tied to connection state: %j", async (state) => {
    await setLocale("ja", false);
    vi.mocked(listMcpConnections).mockResolvedValue({ connections: [{ id: "connection-ja", client_name: "Test AI", scopes: ["apps:read", "apps:write"], created_at: 1, revoked_at: state.revoked_at, expires_at: state.expires_at }] });
    await mount(createElement(ConnectedMcpApps));
    await act(async () => button("管理する").click());
    expect(container.textContent).toContain("アプリの作成とソースの更新");
    expect(Boolean(button("Test AIの接続を解除"))).toBe(state.active);
    expect(revokeMcpConnection).not.toHaveBeenCalled();
  });
  it("returns through existing login with a same-origin next route", async () => {
    vi.mocked(getConsentRequest).mockRejectedValue(
      new ManagementOAuthError(401),
    );
    await mount();
    expect(navigate).toHaveBeenCalledWith(
      "/sign-in?next=%2Foauth%2Fauthorize%3Frequest_id%3Drequest",
    );
    expect(decideConsent).not.toHaveBeenCalled();
  });
  it("submits only selected permissions and the session-bound consent token", async () => {
    vi.mocked(decideConsent).mockRejectedValue(new ManagementOAuthError(404));
    await mount();
    await act(async () => button("Connect").click());
    expect(decideConsent).toHaveBeenCalledWith(
      "request",
      true,
      ["apps:read", "apps:write"],
      "csrf",
      [],
    );
    expect(container.querySelector('[role="alert"]')?.textContent).toContain(
      "Couldn’t complete the connection",
    );
  });
  it("cancel sends a denial; expired requests never expose approval controls", async () => {
    vi.mocked(decideConsent).mockRejectedValue(new ManagementOAuthError(404));
    await mount();
    await act(async () => button("Cancel").click());
    expect(decideConsent).toHaveBeenCalledWith(
      "request",
      false,
      ["apps:read", "apps:write"],
      "csrf",
      [],
    );
    await act(async () => root.unmount());
    root = createRoot(container);
    vi.mocked(getConsentRequest).mockRejectedValue(
      new ManagementOAuthError(404),
    );
    await mount();
    expect(button("Connect")).toBeUndefined();
  });
  it("revokes exactly the selected connection and renders the returned status", async () => {
    const connection = {
      id: "connection-one",
      client_name: "Claude Code",
      scopes: ["apps:read"] as const,
      created_at: 1,
      expires_at: 9999999999,
      revoked_at: null,
    };
    vi.mocked(listMcpConnections)
      .mockResolvedValueOnce({
        connections: [{ ...connection, scopes: [...connection.scopes] }],
      })
      .mockResolvedValueOnce({
        connections: [
          { ...connection, scopes: [...connection.scopes], revoked_at: 2 },
        ],
      });
    vi.mocked(revokeMcpConnection).mockResolvedValue({ status: "revoked" });
    await mount(createElement(ConnectedMcpApps));
    await act(async () => button("Manage").click());
    await act(async () => button("Disconnect Claude Code").click());
    expect(revokeMcpConnection).not.toHaveBeenCalled();
    await act(async () =>
      container
        .querySelector<HTMLButtonElement>("dialog .settings-button--danger")!
        .click(),
    );
    expect(revokeMcpConnection).toHaveBeenCalledWith("connection-one");
    expect(container.textContent).toContain("Disconnected");
    expect(button("Revoke access")).toBeUndefined();
  });
});

it("keeps edits as drafts, cancels without a permission write, and includes them only on approval", async () => {
  const permission = {
    instance_id: "ledger",
    title: "家計簿",
    access_level: "read" as const,
    saved_data_supported: true,
    operations_supported: true,
    version: 3,
    schema_id: "s",
    catalog_ref: "c",
    operations: [],
  };
  vi.mocked(listMcpPermissions).mockResolvedValue({ instances: [permission] });
  vi.mocked(getMcpPermission).mockResolvedValue(permission);
  vi.mocked(decideConsent).mockRejectedValue(new ManagementOAuthError(503));
  await mount();
  expect(container.querySelector(".mcp-permission-list")).toBeNull();
  await act(async () => button("Review app permissions").click());
  await act(async () =>
    container.querySelector<HTMLButtonElement>(".mcp-permission-row")!.click(),
  );
  await act(async () =>
    (
      container.querySelector('input[value="write"]') as HTMLInputElement
    ).click(),
  );
  await act(async () => button("Keep draft and return").click());
  expect(saveMcpPermission).not.toHaveBeenCalled();
  expect(window.location.search).toBe("?request_id=request");
  await act(async () => button("Cancel").click());
  expect(decideConsent).toHaveBeenLastCalledWith(
    "request",
    false,
    ["apps:read", "apps:write"],
    "csrf",
    [],
  );
  await act(async () => button("Save changes and connect").click());
  expect(decideConsent).toHaveBeenLastCalledWith(
    "request",
    true,
    ["apps:read", "apps:write"],
    "csrf",
    [
      {
        instance_id: "ledger",
        access_level: "write",
        expected_version: 3,
        expected_catalog_ref: "c",
      },
    ],
  );
  expect(saveMcpPermission).not.toHaveBeenCalled();
});

it("describes all six scopes", async () => {
  vi.mocked(getConsentRequest).mockResolvedValue({
    client_name: "ChatGPT",
    redirect_origin: "https://chatgpt.com",
    scopes: [
      "apps:read",
      "apps:write",
      "apps:delete",
      "instance_access:request",
      "instance_data:read",
      "instance_operations:execute",
    ],
    csrf_token: "csrf",
    expires_at: 9999999999,
    account_email: "alice@test",
  });
  await mount();
  expect(
    container.querySelectorAll<HTMLInputElement>('input[type="checkbox"]'),
  ).toHaveLength(6);
  expect(container.textContent).toContain(
    "Run app operations allowed by shared app permissions",
  );
});
