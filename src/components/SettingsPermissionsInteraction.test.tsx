// @vitest-environment jsdom
import { act, createElement, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { beforeEach, afterEach, it, expect, vi } from "vitest";
import McpPermissionsPage from "./McpPermissionsPage";
import SettingsProfile from "./SettingsProfile";
import {
  getMcpPermission,
  listMcpPermissions,
  saveMcpPermission,
  type McpPermission,
} from "../api/mcpPermissionsClient";
import { ManagementOAuthError } from "../api/managementOAuthClient";
import { requestNavigation } from "../app/routing/navigationGuard";
vi.mock("../api/mcpPermissionsClient", async (original) => ({
  ...(await original<typeof import("../api/mcpPermissionsClient")>()),
  getMcpPermission: vi.fn(),
  listMcpPermissions: vi.fn(),
  saveMcpPermission: vi.fn(),
}));
const app: McpPermission = {
  instance_id: "notes",
  title: "Notes",
  access_level: "read",
  version: 4,
  catalog_ref: "catalog",
  schema_id: "s",
  saved_data_supported: true,
  operations_supported: true,
  operations: [
    {
      id: "delete",
      title: "Delete notes",
      description: "Remove notes",
      state_access: "read_write",
    },
  ],
};
let host: HTMLDivElement, root: Root;
const navigate = vi.fn();
beforeEach(() => {
  vi.clearAllMocks();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  vi.mocked(getMcpPermission).mockResolvedValue(app);
  vi.mocked(listMcpPermissions).mockResolvedValue({ instances: [app] });
  vi.mocked(saveMcpPermission).mockResolvedValue({});
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});
async function mount(element: ReactElement) {
  await act(async () => root.render(element));
}
function button(text: string) {
  return [...host.querySelectorAll("button")].find(
    (b) => b.textContent === text,
  )!;
}
it("keeps drafts and the confirmed value separate after a failed save, then updates on retry", async () => {
  vi.mocked(saveMcpPermission)
    .mockRejectedValueOnce(new ManagementOAuthError(503))
    .mockResolvedValueOnce({});
  await mount(
    createElement(McpPermissionsPage, { instanceId: "notes", navigate }),
  );
  await act(async () =>
    host.querySelector<HTMLInputElement>('input[value="write"]')!.click(),
  );
  await act(async () => button("Save changes").click());
  expect(host.querySelector(".mcp-permission-identity")?.textContent).toContain(
    "Data access only",
  );
  expect(
    host.querySelector<HTMLInputElement>('input[value="write"]')!.checked,
  ).toBe(true);
  expect(host.textContent).toContain("Your changes are still here");
  await act(async () => button("Save changes").click());
  expect(saveMcpPermission).toHaveBeenLastCalledWith(app, "write");
  expect(host.querySelector(".mcp-permission-identity")?.textContent).toContain(
    "Data + changes",
  );
  expect(host.textContent).toContain("Permissions saved");
  expect(host.querySelector(".settings-save-bar")).toBeNull();
});
it("a version conflict blocks stale resubmission until latest permissions are loaded", async () => {
  vi.mocked(saveMcpPermission).mockRejectedValue(new ManagementOAuthError(409));
  await mount(
    createElement(McpPermissionsPage, { instanceId: "notes", navigate }),
  );
  await act(async () =>
    host.querySelector<HTMLInputElement>('input[value="write"]')!.click(),
  );
  await act(async () => button("Save changes").click());
  expect(button("Save changes").disabled).toBe(true);
  vi.mocked(getMcpPermission).mockResolvedValue({
    ...app,
    version: 5,
    access_level: "full",
  });
  await act(async () => button("Review latest settings").click());
  expect(
    host.querySelector<HTMLInputElement>('input[value="full"]')!.checked,
  ).toBe(true);
  expect(host.querySelector(".settings-save-bar")).toBeNull();
});
it("a failed list read does not look empty or continue loading", async () => {
  vi.mocked(listMcpPermissions).mockRejectedValue(
    new ManagementOAuthError(503),
  );
  await mount(createElement(McpPermissionsPage, { navigate }));
  expect(host.querySelector('[role="alert"]')?.textContent).toContain(
    "Couldn’t load",
  );
  expect(host.textContent).not.toContain("No eligible apps");
  expect(host.textContent).not.toContain("Loading app permissions");
});
it("keeping or discarding profile edits in the navigation dialog never submits the form", async () => {
  const saveName = vi.fn().mockResolvedValue({ name: "Changed" });
  await mount(
    createElement(SettingsProfile, {
      accountState: {
        status: "signed_in",
        session: { user: { id: "u", name: "Before", email: "a@test" } },
      },
      saveName,
    }),
  );
  const input = host.querySelector<HTMLInputElement>("#settings-display-name")!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )!.set!.call(input, "Changed");
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  const proceed = vi.fn();
  await act(async () => requestNavigation(proceed));
  expect(host.querySelector("dialog")).not.toBeNull();
  await act(async () => button("Keep editing").click());
  expect(proceed).not.toHaveBeenCalled();
  expect(saveName).not.toHaveBeenCalled();
  expect(input.value).toBe("Changed");
  await act(async () => requestNavigation(proceed));
  await act(async () => button("Discard").click());
  expect(proceed).toHaveBeenCalledOnce();
  expect(saveName).not.toHaveBeenCalled();
});


it("does not load or expose shared permissions inside an iframe", async () => {
  const frame = document.createElement("iframe");
  document.body.append(frame);
  const original = window;
  vi.stubGlobal("window", frame.contentWindow);
  try {
    vi.mocked(getMcpPermission).mockClear();
    await mount(createElement(McpPermissionsPage, {instanceId: "notes", navigate}));
    expect(getMcpPermission).not.toHaveBeenCalled();
    expect(host.querySelector('input[type="radio"]')).toBeNull();
  } finally {
    vi.stubGlobal("window", original);
    frame.remove();
  }
});
