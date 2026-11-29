// @vitest-environment jsdom
import { beforeEach, afterEach, it, expect, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import InstanceAccessConsent from "./InstanceAccessConsent";
import { installExtensions } from "@/app/extensions/registry";
import {
  getAccessRequest,
  decideAccessRequest,
  saveMcpPermission,
  type AccessRequest,
} from "../api/mcpPermissionsClient";
vi.mock("../api/mcpPermissionsClient", () => ({
  getAccessRequest: vi.fn(),
  decideAccessRequest: vi.fn(),
  saveMcpPermission: vi.fn(),
}));
const context: AccessRequest = {
  request_id: "r",
  status: "pending",
  expires_at: 9999999999,
  account_email: "a@test",
  csrf_token: "csrf",
  client_name: "ChatGPT",
  capabilities: ["operations.invoke"],
  suggested_access_level: "write",
  permission: {
    instance_id: "ledger",
    title: "家計簿",
    access_level: "no",
    version: 2,
    catalog_ref: "cat",
    schema_id: "s",
    saved_data_supported: true,
    operations_supported: true,
    operations: [
      {
        id: "delete",
        title: "記録を削除",
        description: "記録を削除します。",
        state_access: "read_write",
      },
    ],
  },
};
let el: HTMLDivElement, root: Root;
const navigate = vi.fn();
beforeEach(() => {
  vi.clearAllMocks();
  window.history.replaceState({}, "", "/instance-consent?request_id=r");
  el = document.createElement("div");
  document.body.append(el);
  root = createRoot(el);
  vi.mocked(getAccessRequest).mockResolvedValue(context);
  vi.mocked(decideAccessRequest).mockResolvedValue({ status: "approved" });
});
afterEach(() => {
  act(() => root.unmount());
  installExtensions();
  el.remove();
});
const mount = () =>
  act(async () =>
    root.render(createElement(InstanceAccessConsent, { navigate })),
  );
const button = (name: string) =>
  [...el.querySelectorAll("button")].find((b) => b.textContent === name)!;
it("shows current no separately from suggested write, exposes deletion, and saves a single decision", async () => {
  await mount();
  expect(el.textContent).toContain("Current permission Not allowed");
  expect(button("Save and continue").disabled).toBe(true);
  await act(async () => button("Select required permission").click());
  expect(
    (el.querySelector('input[value="write"]') as HTMLInputElement).checked,
  ).toBe(true);
  expect(el.textContent).toContain("記録を削除");
  expect(decideAccessRequest).not.toHaveBeenCalled();
  await act(async () => button("Save and continue").click());
  expect(decideAccessRequest).toHaveBeenCalledWith(context, true, "write");
  expect(saveMcpPermission).not.toHaveBeenCalled();
  expect(el.textContent).toContain(
    "This approval hasn’t run an operation or changed app data",
  );
});
it("denies without changing the shared permission", async () => {
  vi.mocked(decideAccessRequest).mockResolvedValue({ status: "denied" });
  await mount();
  await act(async () => button("Cancel").click());
  expect(decideAccessRequest).toHaveBeenCalledWith(context, false, "no");
  expect(saveMcpPermission).not.toHaveBeenCalled();
  expect(el.querySelector('input[type="radio"]')).toBeNull();
});
it("names the deployment's installation instead of the hosted product", async () => {
  installExtensions({ labels: { siteName: "Acme Cloud" } });
  await mount();
  expect(el.querySelector(".mcp-consent-brand")?.textContent).toBe(
    "Acme Cloud",
  );
  expect(el.querySelector(".settings-eyebrow")?.textContent).toBe(
    "Acme Cloud account",
  );
});
it("completed or expired requests never expose approval controls", async () => {
  vi.mocked(getAccessRequest).mockResolvedValue({
    ...context,
    status: "expired",
  });
  await mount();
  expect(button("Save and continue")).toBeUndefined();
  expect(el.textContent).toContain("This request has expired");
});
