// @vitest-environment jsdom
import { act } from "react-dom/test-utils";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { VolumeSummary } from "@/components/personal-apps/types";

const client = vi.hoisted(() => ({ resetState: vi.fn(), remove: vi.fn(), readVolumeOperation: vi.fn() }));
vi.mock("@/components/personal-apps/computeClient", () => ({ computeClient: client }));
import InstanceRemoval from "./InstanceRemoval";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const host = document.createElement("div");
const root = createRoot(host);
const onChanged = vi.fn();
const onRemoved = vi.fn();
const volume = (status: VolumeSummary["status"]): VolumeSummary => ({
  status, capacity_bytes: 1, usage_bytes: 1, usage_measured_at: null, latest_checkpoint_id: null,
  checkpoint_current: false, checkpoints: [], active_operation: null, recent_operations: [],
});
const render = (summary: VolumeSummary | null) => act(() => root.render(
  <InstanceRemoval instanceId="cinst_1" volume={summary} onChanged={onChanged} onRemoved={onRemoved} />));
const button = (label: string) => [...host.querySelectorAll("button")].find(item => item.textContent === label);
const click = (label: string) => act(async () => { button(label)!.click(); });

beforeEach(() => vi.clearAllMocks());
afterEach(() => act(() => root.render(null)));

describe("self-hosted app removal", () => {
  it("deletes Runner data only after a confirmation that says it cannot be undone", async () => {
    client.resetState.mockResolvedValue({ status: "deleting", operation: { id: "vop_1", kind: "delete", status: "succeeded", error: null } });
    render(volume("ready"));
    expect(button("Remove app")).toBeUndefined();
    await click("Delete data");
    expect(client.resetState).not.toHaveBeenCalled();
    expect(host.querySelector("[role=alertdialog]")?.textContent).toContain(
      "Delete this data from its Runner, including its checkpoints? This cannot be undone.");
    await click("Cancel");
    expect(host.querySelector("[role=alertdialog]")).toBeNull();
    await click("Delete data");
    await click("Delete data");
    expect(client.resetState).toHaveBeenCalledWith("cinst_1");
    expect(client.remove).not.toHaveBeenCalled();
    expect(onChanged).toHaveBeenCalledTimes(1);
    expect(host.querySelector("[role=status]")?.textContent).toBe("Deleting data: done.");
  });

  it("removes an app without Runner data after its own confirmation", async () => {
    client.remove.mockResolvedValue({ status: "deleted" });
    for (const summary of [null, volume("none"), volume("missing")]) {
      vi.clearAllMocks();
      render(summary);
      expect(button("Delete data")).toBeUndefined();
      await click("Remove app");
      expect(client.remove).not.toHaveBeenCalled();
      expect(host.querySelector("[role=alertdialog]")?.textContent).toContain(
        "Remove this app? Its data is deleted and its network addresses are released. This cannot be undone.");
      await click("Remove app");
      expect(client.remove).toHaveBeenCalledWith("cinst_1");
      expect(onRemoved).toHaveBeenCalledTimes(1);
      act(() => root.render(null));
    }
  });

  it("keeps the app and says why when the server refuses", async () => {
    client.remove.mockRejectedValue(Object.assign(new Error("instance_not_stopped"), {
      code: "instance_not_stopped", details: { blockers: ["run_stop_unconfirmed", "tcp_binding_live"] } }));
    render(null);
    await click("Remove app");
    await click("Remove app");
    expect(onRemoved).not.toHaveBeenCalled();
    expect(host.querySelector("[role=alert]")?.textContent).toBe(
      "Stop this app and wait until it has stopped, then try again. (run_stop_unconfirmed, tcp_binding_live)");
    expect(button("Remove app")!.disabled).toBe(false);
  });

  it("does not start a second operation while one is active", () => {
    render({ ...volume("ready"), active_operation: { id: "vop_2", kind: "checkpoint", status: "running" } });
    expect(button("Delete data")!.disabled).toBe(true);
  });
});
