// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import type { PersonalApp } from "./types";
const { stop } = vi.hoisted(() => ({ stop: vi.fn() }));
vi.mock("./computeClient", () => ({
  computeClient: { stop, setRuntimePolicy: vi.fn() },
}));
import RuntimeNetworkControls from "./RuntimeNetworkControls";
let container: HTMLDivElement;
let root: Root | null = null;
afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
  root = null;
  stop.mockReset();
});
const app = {
  instance_id: "cinst_stop",
  execution_class: "Hosted",
  runtime_state: "ready",
  runtime_policy: {
    mode: "on_demand",
    desired_state: "stopped",
    generation: 0,
    reconcile_status: "idle",
  },
} as PersonalApp;
async function render(value: PersonalApp, onChanged = vi.fn()) {
  container = document.createElement("div");
  document.body.appendChild(container);
  await act(async () => {
    root = createRoot(container);
    root.render(<RuntimeNetworkControls app={value} onChanged={onChanged} />);
  });
  return [...container.querySelectorAll("button")].find(
    (b) => b.textContent === "Stop",
  );
}
it("stops the exact hosted Instance without changing its availability policy", async () => {
  stop.mockResolvedValue({ status: "stopping" });
  const changed = vi.fn().mockResolvedValue(undefined);
  const button = await render(app, changed);
  expect(button).toBeDefined();
  await act(async () => button!.click());
  expect(stop).toHaveBeenCalledWith("cinst_stop");
  expect(changed).toHaveBeenCalledOnce();
});
it.each(["Browser", "sleeping", "requested"])(
  "does not offer Stop for %s",
  async (kind) => {
    const value =
      kind === "Browser"
        ? { ...app, execution_class: "Browser" as const }
        : kind === "sleeping"
          ? { ...app, runtime_state: "sleeping" as const }
          : {
              ...app,
              prepared_import: {
                stop_requested_at: "2026-10-15",
              } as PersonalApp["prepared_import"],
            };
    expect(await render(value)).toBeUndefined();
  },
);
