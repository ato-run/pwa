// @vitest-environment jsdom
/**
 * A Process App is an App — the data panel's half of that claim
 * (ato-pwa#327).
 *
 * An App whose data lives as files on its runner gets the same panel, the
 * same facts grid, and the same removal path as a browser-storage App. The
 * only word the panel spends on the difference is the Stored line:
 * "Saved as files". Backend vocabulary — filesystem, revision, lane —
 * stays out of the copy.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { act } from "react";

import { DataPanel } from "@/components/personal-apps/DataPanel";
import type { DataPreview } from "@/components/personal-apps/types";

let container: HTMLDivElement;
let root: Root | null = null;

beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
});

afterEach(() => {
  act(() => root?.unmount());
  root = null;
  container.remove();
});

/** What a filesystem-backed App's data looks like: files, counted as files. */
function filesystemPreview(): DataPreview {
  return {
    storage: {
      kind: "process_filesystem",
      protocol: "ato.state.filesystem@1",
    },
    revision: 5,
    updated_at: "2026-09-03T00:00:00.000Z",
    item_count: 1,
    total_bytes: 40_960,
    items: [
      {
        id: "db",
        lane: "process_filesystem",
        label: "app data",
        shape: "empty",
        summary: "1 file",
        detail: "",
        detail_truncated: false,
        bytes: 40_960,
      },
    ],
    items_truncated: false,
    lanes: [
      {
        kind: "process_filesystem",
        protocol: "ato.state.filesystem@1",
        revision: 5,
        updated_at: "2026-09-03T00:00:00.000Z",
        item_count: 1,
        total_bytes: 40_960,
      },
    ],
  };
}

describe("My Data for an app whose data is files", () => {
  it("says 'Saved as files' — the one honest word for the difference", async () => {
    await act(async () => {
      root = createRoot(container);
      root.render(
        createElement(DataPanel, {
          preview: filesystemPreview(),
          loading: false,
          error: null,
          siblings: [],
          onOpenSibling: () => {},
          children: null,
        }),
      );
    });

    const stored = [...container.querySelectorAll(".data-facts dt")].find(
      (dt) => dt.textContent === "Stored",
    );
    expect(stored?.nextElementSibling?.textContent).toBe("Saved as files");
    // And the architecture stays out of the copy.
    const text = (container.textContent ?? "").toLowerCase();
    for (const internal of ["filesystem", "revision", "lane", "runner"]) {
      expect(text, internal).not.toContain(internal);
    }
  });
});

describe("paged item lists", () => {
  function manyItemsPreview(): DataPreview {
    return {
      storage: { kind: "browser_local_storage", protocol: "ato.test@1" },
      revision: 1,
      updated_at: "2026-09-03T00:00:00.000Z",
      item_count: 5,
      total_bytes: 500,
      items: Array.from({ length: 5 }, (_, i) => ({
        id: `item-${i}`,
        lane: "browser_local_storage" as const,
        label: `Item ${i}`,
        shape: "text" as const,
        summary: `summary ${i}`,
        detail: `detail ${i}`,
        detail_truncated: false,
        bytes: 100,
      })),
      items_truncated: false,
      lanes: [
        {
          kind: "browser_local_storage" as const,
          protocol: "ato.test@1",
          revision: 1,
          updated_at: "2026-09-03T00:00:00.000Z",
          item_count: 5,
          total_bytes: 500,
        },
      ],
    };
  }

  async function renderPaged() {
    await act(async () => {
      root = createRoot(container);
      root.render(
        createElement(DataPanel, {
          preview: manyItemsPreview(),
          loading: false,
          error: null,
          siblings: [],
          onOpenSibling: () => {},
          pageSize: 2,
          children: null,
        }),
      );
    });
  }

  it("pages instead of growing, with edge-disabled controls", async () => {
    await renderPaged();

    expect(container.querySelectorAll(".data-list .data-row")).toHaveLength(2);
    const status = container.querySelector(".data-page-status");
    expect(status?.textContent).toMatch(/1–2 of 5/);
    const [prev, next] = Array.from(
      container.querySelectorAll<HTMLButtonElement>(".data-page-btn"),
    );
    expect(prev.disabled).toBe(true);
    expect(next.disabled).toBe(false);

    await act(async () => {
      next.click();
    });
    expect(container.querySelectorAll(".data-list .data-row")).toHaveLength(2);
    expect(container.querySelector(".data-page-status")?.textContent).toMatch(
      /3–4 of 5/,
    );

    await act(async () => {
      next.click();
    });
    expect(container.querySelectorAll(".data-list .data-row")).toHaveLength(1);
    expect(container.querySelector(".data-page-status")?.textContent).toMatch(
      /5–5 of 5/,
    );
    const buttons = Array.from(
      container.querySelectorAll<HTMLButtonElement>(".data-page-btn"),
    );
    expect(buttons[0].disabled).toBe(false);
    expect(buttons[1].disabled).toBe(true);

    await act(async () => {
      buttons[0].click();
    });
    expect(container.querySelector(".data-page-status")?.textContent).toMatch(
      /3–4 of 5/,
    );
  });

  it("lists everything when no page size is given", async () => {
    await act(async () => {
      root = createRoot(container);
      root.render(
        createElement(DataPanel, {
          preview: manyItemsPreview(),
          loading: false,
          error: null,
          siblings: [],
          onOpenSibling: () => {},
          children: null,
        }),
      );
    });

    expect(container.querySelectorAll(".data-list .data-row")).toHaveLength(5);
    expect(container.querySelector(".data-pages")).toBeNull();
  });
});
