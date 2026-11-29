// @vitest-environment jsdom
/**
 * Dismissing a preset — a launcher preference, not a deletion.
 *
 * The asymmetry with `homeLayout` is the point of most of these: a failure to
 * read must leave the tile VISIBLE, because a tile that reappears is one tap
 * to dismiss again, while a tile that silently disappears is a feature the
 * person can no longer find.
 */
import { describe, it, expect, beforeEach } from "vitest";

import {
  DISMISSED_PRESETS_STORAGE_KEY,
  dismissPreset,
  readDismissedPresets,
  restorePreset,
  writeDismissedPresets,
} from "@/components/personal-apps/presetDismissal";

beforeEach(() => {
  window.localStorage.clear();
});

describe("reading", () => {
  it("reports nothing dismissed before anything happens", () => {
    expect(readDismissedPresets()).toEqual([]);
  });

  it("round-trips what was written", () => {
    writeDismissedPresets(["ato.playground"]);
    expect(readDismissedPresets()).toEqual(["ato.playground"]);
  });

  it("shows the tile when the stored value is malformed", () => {
    window.localStorage.setItem(DISMISSED_PRESETS_STORAGE_KEY, "{not json");
    expect(readDismissedPresets()).toEqual([]);
  });

  it("shows the tile when the stored SHAPE is from another version", () => {
    // An object rather than the v1 array. Ignored, not migrated.
    window.localStorage.setItem(
      DISMISSED_PRESETS_STORAGE_KEY,
      JSON.stringify({ dismissed: ["ato.playground"] }),
    );
    expect(readDismissedPresets()).toEqual([]);
  });

  it("drops entries that are not usable ids", () => {
    window.localStorage.setItem(
      DISMISSED_PRESETS_STORAGE_KEY,
      JSON.stringify(["ato.playground", 7, null, "", { id: "x" }]),
    );
    expect(readDismissedPresets()).toEqual(["ato.playground"]);
  });

  it("collapses duplicates", () => {
    window.localStorage.setItem(
      DISMISSED_PRESETS_STORAGE_KEY,
      JSON.stringify(["a", "b", "a"]),
    );
    expect(readDismissedPresets()).toEqual(["a", "b"]);
  });

  it("shows the tile when storage cannot be read at all", () => {
    const hostile = {
      getItem() {
        throw new Error("private mode");
      },
    } as unknown as Storage;
    expect(readDismissedPresets(hostile)).toEqual([]);
  });
});

describe("dismissing and restoring", () => {
  it("dismisses, and survives a reload", () => {
    expect(dismissPreset("ato.playground")).toEqual(["ato.playground"]);
    // Re-read from storage, as a fresh page load would.
    expect(readDismissedPresets()).toEqual(["ato.playground"]);
  });

  it("dismissing twice does not stack up duplicates", () => {
    dismissPreset("ato.playground");
    expect(dismissPreset("ato.playground")).toEqual(["ato.playground"]);
  });

  it("restores exactly the one asked for", () => {
    writeDismissedPresets(["ato.playground", "ato.other"]);
    expect(restorePreset("ato.playground")).toEqual(["ato.other"]);
    expect(readDismissedPresets()).toEqual(["ato.other"]);
  });

  it("restoring something that was never dismissed changes nothing", () => {
    writeDismissedPresets(["ato.other"]);
    expect(restorePreset("ato.playground")).toEqual(["ato.other"]);
  });

  it("keeps working on screen when the write fails", () => {
    // Reads fine, refuses to persist — Safari private mode's classic shape.
    const readonlyStore = {
      getItem: () => null,
      setItem() {
        throw new Error("quota");
      },
      removeItem: () => {},
    } as unknown as Storage;
    expect(() => dismissPreset("ato.playground", readonlyStore)).not.toThrow();
    expect(dismissPreset("ato.playground", readonlyStore)).toEqual([
      "ato.playground",
    ]);
  });
});
