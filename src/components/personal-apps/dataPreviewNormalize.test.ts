/**
 * The API client is where version skew stops.
 *
 * `lanes[]` and `DataItem.lane` arrived with the multi-lane preview. An API
 * rolled back below that — or a cached answer from one — would otherwise reach
 * UI that calls `preview.lanes.filter(...)`, and a survivable skew would show
 * up as a blank screen. Normalising once at the boundary keeps every consumer
 * written against one shape.
 */
import { describe, expect, it } from "vitest";

import { normalizeDataPreview } from "@/components/personal-apps/computeClient";
import type { DataPreview } from "@/components/personal-apps/types";

/** Exactly what the API returned before `lanes` existed. */
function legacyPreview(overrides: Partial<DataPreview> = {}): DataPreview {
  return {
    storage: { kind: "browser_local_storage", protocol: "ato.materialize.browser@1" },
    revision: 4,
    updated_at: "2026-09-11T00:00:00.000Z",
    item_count: 1,
    total_bytes: 12,
    items: [
      {
        id: "notes",
        label: "Notes",
        shape: "text",
        summary: "hello",
        detail: "hello",
        detail_truncated: false,
        bytes: 12,
      },
    ] as DataPreview["items"],
    items_truncated: false,
    ...overrides,
  } as DataPreview;
}

describe("normalizeDataPreview", () => {
  it("synthesises one lane from a response that has none", () => {
    // `lanes` genuinely absent, as an older API would send it.
    const raw = legacyPreview();
    delete (raw as Partial<DataPreview>).lanes;

    const preview = normalizeDataPreview(raw);

    expect(preview.lanes).toEqual([
      {
        kind: "browser_local_storage",
        protocol: "ato.materialize.browser@1",
        revision: 4,
        updated_at: "2026-09-11T00:00:00.000Z",
        item_count: 1,
        total_bytes: 12,
      },
    ]);
  });

  it("gives legacy items the lane they came from", () => {
    const raw = legacyPreview();
    delete (raw as Partial<DataPreview>).lanes;

    expect(normalizeDataPreview(raw).items[0].lane).toBe(
      "browser_local_storage",
    );
  });

  it("carries a legacy unavailable_reason onto the synthesised lane", () => {
    const raw = legacyPreview({
      item_count: 0,
      total_bytes: 0,
      items: [],
      unavailable_reason: "This app keeps its data in files.",
    });
    delete (raw as Partial<DataPreview>).lanes;

    const preview = normalizeDataPreview(raw);
    expect(preview.lanes[0].unavailable_reason).toBe(
      "This app keeps its data in files.",
    );
  });

  it("leaves a current response alone", () => {
    const current = legacyPreview({
      lanes: [
        {
          kind: "instance_shared_storage",
          protocol: "ato.browser.instance-state/claude-storage@1",
          revision: 9,
          updated_at: null,
          item_count: 1,
          total_bytes: 12,
        },
      ],
      items: [
        {
          id: "notes",
          lane: "instance_shared_storage",
          label: "Notes",
          shape: "text",
          summary: "hello",
          detail: "hello",
          detail_truncated: false,
          bytes: 12,
        },
      ],
    });

    const preview = normalizeDataPreview(current);
    expect(preview.lanes).toHaveLength(1);
    expect(preview.lanes[0].kind).toBe("instance_shared_storage");
    expect(preview.items[0].lane).toBe("instance_shared_storage");
  });

  it("survives a response missing storage entirely", () => {
    const raw = { item_count: 0, total_bytes: 0, items: [] } as unknown as DataPreview;

    const preview = normalizeDataPreview(raw);

    // Degraded, but a shape the UI can render rather than throw on.
    expect(preview.lanes).toHaveLength(1);
    expect(preview.lanes[0].kind).toBe("none");
  });
});
