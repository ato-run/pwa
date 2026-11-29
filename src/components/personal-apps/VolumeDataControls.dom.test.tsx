// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { act } from "react";

const compute = vi.hoisted(() => ({
  createCheckpoint: vi.fn(),
  restoreCheckpoint: vi.fn(),
  releaseRestoreHold: vi.fn(),
  readVolumeOperation: vi.fn(),
}));
vi.mock("@/components/personal-apps/computeClient", () => ({
  computeClient: compute,
}));

import VolumeDataControls from "@/components/personal-apps/VolumeDataControls";
import type { VolumeSummary } from "@/components/personal-apps/types";

function volume(overrides: Partial<VolumeSummary> = {}): VolumeSummary {
  return {
    status: "ready",
    capacity_bytes: 1024 * 1024 * 1024,
    usage_bytes: 40 * 1024,
    usage_measured_at: "2026-09-19T01:00:00.000Z",
    latest_checkpoint_id: null,
    checkpoint_current: false,
    checkpoints: [],
    active_operation: null,
    recent_operations: [],
    ...overrides,
  };
}

const done = (kind: "checkpoint" | "restore") => ({
  operation: {
    id: "vop_1",
    kind,
    status: "succeeded",
    error: null,
    finished_at: "2026-09-19T01:01:00.000Z",
    recovery_hold:
      kind === "restore"
        ? { generation: 4, status: "active" as const }
        : null,
  },
});

let container: HTMLDivElement;
let root: Root | null = null;

beforeEach(() => {
  vi.clearAllMocks();
  container = document.createElement("div");
  document.body.appendChild(container);
});

afterEach(() => {
  act(() => root?.unmount());
  root = null;
  container.remove();
});

async function mount(summary: VolumeSummary, onChanged = vi.fn()) {
  await act(async () => {
    root = createRoot(container);
    root.render(
      createElement(VolumeDataControls, {
        instanceId: "cinst_1",
        volume: summary,
        onChanged,
      }),
    );
  });
  return onChanged;
}

function button(label: string): HTMLButtonElement {
  const found = Array.from(container.querySelectorAll("button")).find(
    (node) => node.textContent?.trim() === label,
  );
  if (!found) throw new Error(`no button ${label}`);
  return found as HTMLButtonElement;
}

async function settle() {
  for (let i = 0; i < 6; i += 1) {
    await act(async () => {
      await Promise.resolve();
    });
  }
}

describe("Runner volume data controls", () => {
  it("states where the data is and how large, without a checkpoint to restore", async () => {
    await mount(volume());
    expect(container.textContent).toMatch(/On this app's Runner/);
    expect(container.textContent).toMatch(/40 KB of 1024\.0 MB/);
    expect(container.textContent).toMatch(/Last checkpoint\s*None/);
    expect(button("Restore…").disabled).toBe(true);
  });

  it("creates a checkpoint and follows it to the end", async () => {
    compute.createCheckpoint.mockResolvedValue(done("checkpoint"));
    const onChanged = await mount(volume());
    await act(async () => button("Create checkpoint").click());
    await settle();
    expect(compute.createCheckpoint).toHaveBeenCalledWith("cinst_1");
    expect(container.textContent).toMatch(/Checkpoint: done\./);
    expect(onChanged).toHaveBeenCalled();
  });

  it("restores the chosen checkpoint after confirmation", async () => {
    compute.restoreCheckpoint.mockResolvedValue(done("restore"));
    compute.releaseRestoreHold.mockResolvedValue({
      recovery_hold: { generation: 4, status: "released" },
    });
    await mount(
      volume({
        checkpoints: [
          { revision_id: "isrev_new", created_at: "2026-09-19T02:00:00Z", byte_size: 2048 },
          { revision_id: "isrev_old", created_at: "2026-09-18T02:00:00Z", byte_size: 1024 },
        ],
      }),
    );
    await act(async () => button("Restore…").click());
    expect(container.textContent).toMatch(
      /Everything saved after this checkpoint is replaced/,
    );
    const select = container.querySelector("select") as HTMLSelectElement;
    await act(async () => {
      select.value = "isrev_old";
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await act(async () => button("Restore").click());
    await settle();
    expect(compute.restoreCheckpoint).toHaveBeenCalledWith("cinst_1", "isrev_old");
    expect(container.textContent).toMatch(/Restore: done\./);
    expect(container.textContent).toMatch(/network access stays off after restore/);
    await act(async () => button("Allow network access").click());
    await settle();
    expect(compute.releaseRestoreHold).toHaveBeenCalledWith(
      "cinst_1",
      "vop_1",
      4,
    );
  });

  it("says why an operation was refused", async () => {
    compute.createCheckpoint.mockRejectedValue(
      Object.assign(new Error("state_volume_operation_in_progress"), {
        code: "state_volume_operation_in_progress",
      }),
    );
    await mount(volume());
    await act(async () => button("Create checkpoint").click());
    await settle();
    expect(container.textContent).toMatch(
      /Another operation on this data is still running/,
    );
  });

  it("keeps the exact restore release available after the page is reopened", async () => {
    compute.releaseRestoreHold.mockResolvedValue({
      recovery_hold: { generation: 7, status: "released" },
    });
    await mount(
      volume({
        recent_operations: [
          {
            id: "vop_reopened",
            kind: "restore",
            status: "succeeded",
            error: null,
            finished_at: "2026-09-19T01:01:00.000Z",
            recovery_hold: { generation: 7, status: "active" },
          },
        ],
      }),
    );
    await act(async () => button("Allow network access").click());
    await settle();
    expect(compute.releaseRestoreHold).toHaveBeenCalledWith(
      "cinst_1",
      "vop_reopened",
      7,
    );
  });

  it("says nothing is stored once the data was deleted", async () => {
    await mount(volume({ status: "none", usage_bytes: null }));
    expect(container.textContent).toMatch(/Nothing stored yet/);
    expect(container.textContent).not.toMatch(/On this app's Runner/);
    expect(button("Create checkpoint").disabled).toBe(true);
  });

  it("offers nothing that needs the volume when it is missing", async () => {
    await mount(volume({ status: "missing" }));
    expect(container.textContent).toMatch(/No longer on its Runner/);
    expect(button("Create checkpoint").disabled).toBe(true);
  });
});
