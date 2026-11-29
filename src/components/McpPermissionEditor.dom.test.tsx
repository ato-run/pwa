// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import McpPermissionEditor from "./McpPermissionEditor";
import type { McpPermission } from "@/api/mcpPermissionsClient";

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;
const permission: McpPermission = {
  instance_id: "cinst_native",
  schema_id: "schema",
  title: "Native app",
  version: 2,
  catalog_ref: null,
  access_level: "read",
  assets_supported: true,
  saved_data_supported: false,
  operations_supported: false,
  operations: [],
};
let dispose: (() => void) | undefined;
afterEach(() => {
  act(() => dispose?.());
  dispose = undefined;
});
async function render(value = permission, disabled = false) {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container),
    change = vi.fn();
  dispose = () => {
    root.unmount();
    container.remove();
  };
  await act(async () =>
    root.render(
      createElement(McpPermissionEditor, {
        permission: value,
        value: "read",
        onChange: change,
        disabled,
      }),
    ),
  );
  return { container, change };
}
describe("Native Assets permission editor", () => {
  it("uses existing levels for Files without enabling saved data or operations", async () => {
    const { container, change } = await render();
    expect(container.textContent).toContain("Read files");
    expect(container.textContent).toContain("Read, upload and delete files");
    expect(container.textContent).toContain(
      "File access is available. Saved data and app operations are unavailable.",
    );
    expect(
      [...container.querySelectorAll(".permission-impact li.is-enabled")].map(
        (item) => item.textContent,
      ),
    ).toEqual(["Read files: allowed"]);
    await act(async () =>
      container
        .querySelector<HTMLInputElement>('input[value="write"]')!
        .click(),
    );
    expect(change).toHaveBeenCalledOnce();
    expect(change).toHaveBeenCalledWith("write");
    expect(permission.saved_data_supported).toBe(false);
    expect(permission.operations_supported).toBe(false);
  });
  it("does not infer Files support when an older API omits the field", async () => {
    const { container } = await render({
      ...permission,
      assets_supported: undefined,
    });
    expect(container.querySelectorAll(".permission-impact li")).toHaveLength(0);
    expect(container.textContent).not.toContain("File access is available.");
    expect(container.textContent).toContain(
      "Saved data and operations are currently unavailable",
    );
  });
  it("preserves disabled permission editing", async () => {
    const { container, change } = await render(permission, true);
    await act(async () =>
      container
        .querySelector<HTMLInputElement>('input[value="write"]')!
        .click(),
    );
    expect(change).not.toHaveBeenCalled();
  });
});
