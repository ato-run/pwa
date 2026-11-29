// @vitest-environment jsdom
import { it, expect, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import InstanceOperationConsent from "./InstanceOperationConsent";
it.each([
  ["?connection_id=a&instance_id=ledger", "/settings/permissions/ledger"],
  ["?request_id=r", "/instance-consent?request_id=r"],
  ["", "/settings/permissions"],
])("routes legacy links %s into shared settings", async (query, expected) => {
  window.history.replaceState({}, "", `/oauth/instance${query}`);
  const container = document.createElement("div");
  const root = createRoot(container);
  const navigate = vi.fn();
  await act(async () =>
    root.render(createElement(InstanceOperationConsent, { navigate })),
  );
  expect(navigate).toHaveBeenCalledWith(expected);
  act(() => root.unmount());
});
