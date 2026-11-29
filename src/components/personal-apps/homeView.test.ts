// @vitest-environment jsdom
import { describe, expect, it, beforeEach } from "vitest";

import {
  clampSplitRatio,
  homeViewTarget,
  parseHomeView,
  ratioFromDrag,
  readSplitRatio,
  resolveHomeView,
  DEFAULT_SPLIT_RATIO,
  SPLIT_RATIO_STORAGE_KEY,
} from "@/components/personal-apps/homeView";

describe("home view query param", () => {
  it("defaults to the split view", () => {
    expect(parseHomeView("")).toBe("split");
    expect(parseHomeView(null)).toBe("split");
    expect(parseHomeView(undefined)).toBe("split");
    expect(parseHomeView("?view=bogus")).toBe("split");
    expect(parseHomeView("?source=x")).toBe("split");
  });

  it("reads the expanded panes", () => {
    expect(parseHomeView("?view=my-apps")).toBe("my-apps");
    expect(parseHomeView("?view=discover")).toBe("discover");
    expect(parseHomeView("?view=discover&source=x")).toBe("discover");
  });

  it("selects Library at the root and Discover at its own path", () => {
    expect(resolveHomeView("/", "")).toBe("my-apps");
    expect(resolveHomeView("/discover", "")).toBe("discover");
    expect(resolveHomeView("/", "?c=discover-2048")).toBe("discover");
    expect(resolveHomeView("/", "?view=unknown")).toBe("my-apps");
  });

  it("uses the canonical Home and Discover targets", () => {
    expect(homeViewTarget("my-apps")).toBe("/");
    expect(homeViewTarget("discover")).toBe("/discover");
  });

});

describe("split divider ratio", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it("clamps to the draggable range, falling back on garbage", () => {
    expect(clampSplitRatio(65)).toBe(65);
    expect(clampSplitRatio(19)).toBe(20);
    expect(clampSplitRatio(90)).toBe(75);
    expect(clampSplitRatio(Number.NaN)).toBe(DEFAULT_SPLIT_RATIO);
  });

  it("maps pointer travel to a ratio of the row width", () => {
    // 100px right on a 1000px row adds 10 points.
    expect(ratioFromDrag(40, 500, 600, 1000)).toBe(50);
    expect(ratioFromDrag(40, 500, 400, 1000)).toBe(30);
    // Clamped at both ends, and safe on a zero width.
    expect(ratioFromDrag(60, 500, 1500, 1000)).toBe(75);
    expect(ratioFromDrag(25, 500, -500, 1000)).toBe(20);
    expect(ratioFromDrag(40, 500, 600, 0)).toBe(40);
  });

  it("reads the persisted ratio, defaulting when absent or corrupt", () => {
    expect(readSplitRatio()).toBe(DEFAULT_SPLIT_RATIO);
    localStorage.setItem(SPLIT_RATIO_STORAGE_KEY, "55");
    expect(readSplitRatio()).toBe(55);
    localStorage.setItem(SPLIT_RATIO_STORAGE_KEY, "banana");
    expect(readSplitRatio()).toBe(DEFAULT_SPLIT_RATIO);
  });
});
