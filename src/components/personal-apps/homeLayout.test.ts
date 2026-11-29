import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  HOME_LAYOUT_STORAGE_KEY,
  applyLayout,
  applyLayoutBy,
  clearLayout,
  moveInLayout,
  readLayout,
  writeLayout,
} from "@/components/personal-apps/homeLayout";

/** A storage double, so a test can be about behaviour and not about jsdom. */
function fakeStorage(initial: Record<string, string> = {}): Storage {
  const map = new Map(Object.entries(initial));
  return {
    get length() {
      return map.size;
    },
    clear: () => map.clear(),
    getItem: (key: string) => map.get(key) ?? null,
    key: (index: number) => Array.from(map.keys())[index] ?? null,
    removeItem: (key: string) => void map.delete(key),
    setItem: (key: string, value: string) => void map.set(key, value),
  } as Storage;
}

/** Storage that throws on every operation — private mode, or blocked by policy. */
function hostileStorage(): Storage {
  const boom = () => {
    throw new Error("storage unavailable");
  };
  return {
    get length(): number {
      return boom();
    },
    clear: boom,
    getItem: boom,
    key: boom,
    removeItem: boom,
    setItem: boom,
  } as unknown as Storage;
}

const group = (compute_id: string) => ({ compute_id });

describe("reading a saved order", () => {
  it("round-trips an order", () => {
    const storage = fakeStorage();
    writeLayout(["c", "a", "b"], storage);
    expect(readLayout(storage)).toEqual(["c", "a", "b"]);
  });

  it("stores compute ids and nothing else", () => {
    const storage = fakeStorage();
    writeLayout(["cmp_1", "cmp_2"], storage);
    // An App object in storage would be a stale copy of the listing: a rename
    // would come back wrong and a removed App would come back from the dead.
    expect(JSON.parse(storage.getItem(HOME_LAYOUT_STORAGE_KEY) as string)).toEqual([
      "cmp_1",
      "cmp_2",
    ]);
  });

  it("reports no layout rather than an empty one when nothing is stored", () => {
    // `null` means "never arranged, use the default order". `[]` would mean
    // "arranged into nothing", which nobody can produce and must never be
    // inferred from an absent or broken value.
    expect(readLayout(fakeStorage())).toBeNull();
  });

  it("falls back when the stored value is not JSON", () => {
    expect(readLayout(fakeStorage({ [HOME_LAYOUT_STORAGE_KEY]: "{not json" }))).toBeNull();
  });

  it("falls back when the stored value is a shape this version does not know", () => {
    // e.g. an older schema that stored an object rather than a bare array.
    const storage = fakeStorage({
      [HOME_LAYOUT_STORAGE_KEY]: JSON.stringify({ version: 0, order: ["a"] }),
    });
    expect(readLayout(storage)).toBeNull();
  });

  it("drops non-string entries and keeps the usable ones", () => {
    const storage = fakeStorage({
      [HOME_LAYOUT_STORAGE_KEY]: JSON.stringify(["a", 7, null, "b", ""]),
    });
    expect(readLayout(storage)).toEqual(["a", "b"]);
  });

  it("dedupes on read", () => {
    const storage = fakeStorage({
      [HOME_LAYOUT_STORAGE_KEY]: JSON.stringify(["a", "b", "a"]),
    });
    expect(readLayout(storage)).toEqual(["a", "b"]);
  });

  it("survives storage that throws on access", () => {
    // Reading can throw, not only writing — this must not reach the launcher.
    expect(() => readLayout(hostileStorage())).not.toThrow();
    expect(readLayout(hostileStorage())).toBeNull();
    expect(() => writeLayout(["a"], hostileStorage())).not.toThrow();
    expect(() => clearLayout(hostileStorage())).not.toThrow();
  });

  it("survives storage being absent entirely", () => {
    expect(readLayout(null)).toBeNull();
    expect(() => writeLayout(["a"], null)).not.toThrow();
  });

  it("forgets the arrangement when cleared", () => {
    const storage = fakeStorage();
    writeLayout(["a"], storage);
    clearLayout(storage);
    expect(readLayout(storage)).toBeNull();
  });
});

describe("reconciling a saved order with the Apps that exist", () => {
  it("keeps grouping's order while nothing has been arranged", () => {
    // Entering edit mode must not freeze the recent order; only an actual
    // rearrangement does.
    const groups = [group("a"), group("b"), group("c")];
    expect(applyLayout(groups, null).map((g) => g.compute_id)).toEqual([
      "a",
      "b",
      "c",
    ]);
    expect(applyLayout(groups, []).map((g) => g.compute_id)).toEqual([
      "a",
      "b",
      "c",
    ]);
  });

  it("restores a saved order over the default one", () => {
    const groups = [group("a"), group("b"), group("c")];
    expect(
      applyLayout(groups, ["c", "a", "b"]).map((g) => g.compute_id),
    ).toEqual(["c", "a", "b"]);
  });

  it("ignores ids for Apps that no longer exist", () => {
    // Removed here or on another device. The server's list is the truth about
    // which Apps exist; the layout only orders the ones that do.
    const groups = [group("a"), group("c")];
    expect(
      applyLayout(groups, ["c", "deleted", "a"]).map((g) => g.compute_id),
    ).toEqual(["c", "a"]);
  });

  it("appends an App the layout has never seen, at the end", () => {
    const groups = [group("new"), group("a"), group("b")];
    expect(applyLayout(groups, ["a", "b"]).map((g) => g.compute_id)).toEqual([
      "a",
      "b",
      "new",
    ]);
  });

  it("appends several new Apps in their default order", () => {
    const groups = [group("n1"), group("n2"), group("a")];
    expect(applyLayout(groups, ["a"]).map((g) => g.compute_id)).toEqual([
      "a",
      "n1",
      "n2",
    ]);
  });

  it("collapses a duplicated id to its first position", () => {
    const groups = [group("a"), group("b")];
    expect(applyLayout(groups, ["b", "a", "b"]).map((g) => g.compute_id)).toEqual(
      ["b", "a"],
    );
  });

  it("never renders one App twice, even if the input repeats it", () => {
    const groups = [group("a"), group("a"), group("b")];
    expect(applyLayout(groups, ["a", "b"]).map((g) => g.compute_id)).toEqual([
      "a",
      "b",
    ]);
  });

  it("returns a copy, so the caller's array is not rearranged underneath it", () => {
    const groups = [group("a"), group("b")];
    const result = applyLayout(groups, ["b", "a"]);
    expect(result).not.toBe(groups);
    expect(groups.map((g) => g.compute_id)).toEqual(["a", "b"]);
  });
});

describe("moving one App", () => {
  it("moves an App to the position it was dropped on", () => {
    expect(moveInLayout(["a", "b", "c", "d"], "a", "c")).toEqual([
      "b",
      "c",
      "a",
      "d",
    ]);
  });

  it("moves backwards as well as forwards", () => {
    expect(moveInLayout(["a", "b", "c", "d"], "d", "b")).toEqual([
      "a",
      "d",
      "b",
      "c",
    ]);
  });

  it("is a no-op when dropped on itself", () => {
    expect(moveInLayout(["a", "b"], "a", "a")).toEqual(["a", "b"]);
  });

  it("leaves the order alone when either id is unknown", () => {
    expect(moveInLayout(["a", "b"], "ghost", "a")).toEqual(["a", "b"]);
    expect(moveInLayout(["a", "b"], "a", "ghost")).toEqual(["a", "b"]);
  });

  it("takes the displayed order, which is what makes the first drag correct", () => {
    // Before any arrangement there is nothing in storage, so the order being
    // reasoned about — and dragged within — is grouping's. Persisting THAT
    // snapshot is what freezes it, and only at this moment.
    const displayed = ["recent", "older", "oldest"];
    expect(moveInLayout(displayed, "oldest", "recent")).toEqual([
      "oldest",
      "recent",
      "older",
    ]);
  });
});

describe("the storage key is versioned", () => {
  beforeEach(() => {
    vi.unstubAllEnvs();
  });

  it("names its version, so an old shape is ignored rather than migrated", () => {
    expect(HOME_LAYOUT_STORAGE_KEY).toBe("ato.my-apps.layout.v1");
  });
});

describe("a grid that is not all Apps", () => {
  /**
   * Presets sit in the same grid and the same saved order as Apps, but have
   * no `compute_id` — they have no ComputeInstance. `applyLayoutBy` takes the
   * identity from the caller so that nothing in this file has to know which
   * kind of id it is holding, which is what keeps a preset id from ever
   * being handed to an endpoint that expects a compute id.
   */
  type Tile = { kind: "app" | "preset"; id: string };
  const tile = (kind: Tile["kind"], id: string): Tile => ({ kind, id });
  const ids = (tiles: readonly Tile[]) => tiles.map((t) => t.id);

  const grid: Tile[] = [
    tile("preset", "ato.playground"),
    tile("app", "cmp_1"),
    tile("app", "cmp_2"),
  ];

  it("keeps the default order when nothing has been arranged", () => {
    expect(ids(applyLayoutBy(grid, null, (t) => t.id))).toEqual([
      "ato.playground",
      "cmp_1",
      "cmp_2",
    ]);
  });

  it("lets a preset be arranged among the Apps", () => {
    const layout = ["cmp_1", "ato.playground", "cmp_2"];
    expect(ids(applyLayoutBy(grid, layout, (t) => t.id))).toEqual(layout);
  });

  it("lets a preset be arranged last", () => {
    const layout = ["cmp_2", "cmp_1", "ato.playground"];
    expect(ids(applyLayoutBy(grid, layout, (t) => t.id))).toEqual(layout);
  });

  it("ignores a preset id whose preset is no longer shown", () => {
    // Dismissed, or the feature flag turned off since the order was written.
    const withoutPreset = grid.filter((t) => t.kind === "app");
    const layout = ["cmp_1", "ato.playground", "cmp_2"];
    expect(ids(applyLayoutBy(withoutPreset, layout, (t) => t.id))).toEqual([
      "cmp_1",
      "cmp_2",
    ]);
  });

  it("appends a preset the arrangement predates", () => {
    // An order saved before the preset existed must not hide it.
    const layout = ["cmp_2", "cmp_1"];
    expect(ids(applyLayoutBy(grid, layout, (t) => t.id))).toEqual([
      "cmp_2",
      "cmp_1",
      "ato.playground",
    ]);
  });

  it("collapses a duplicated id to its first position", () => {
    const layout = ["ato.playground", "cmp_1", "ato.playground", "cmp_2"];
    expect(ids(applyLayoutBy(grid, layout, (t) => t.id))).toEqual([
      "ato.playground",
      "cmp_1",
      "cmp_2",
    ]);
  });

  it("moves a preset the same way it moves an App", () => {
    expect(
      moveInLayout(["ato.playground", "cmp_1", "cmp_2"], "ato.playground", "cmp_2"),
    ).toEqual(["cmp_1", "cmp_2", "ato.playground"]);
  });
});
