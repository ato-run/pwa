import { describe, expect, it } from "vitest";
import {
  DATA_TAB_KEY,
  LIBRARY_TAB_KEY,
  MAIL_TAB_KEY,
  SETTINGS_TAB_KEY,
  WORKSPACE_STORAGE_PREFIX,
  closeTab,
  embedModeOf,
  findTab,
  initialWorkspaceState,
  moveTab,
  openApp,
  orderedTabs,
  pinTab,
  readWorkspaceState,
  reAddPreset,
  reconcileTabs,
  routeForTabKey,
  sanitizeWorkspaceState,
  selectTab,
  selectedTab,
  setEmbedMode,
  setPresetInstance,
  setRailExpanded,
  tabKeyFromRoute,
  tabsOfGroup,
  unpinTab,
  workspaceStorageKey,
  writeWorkspaceState,
  type WorkspaceState,
} from "./model";

class MemoryStorage implements Storage {
  private readonly values = new Map<string, string>();
  failReads = false;
  failWrites = false;
  get length() {
    return this.values.size;
  }
  clear() {
    this.values.clear();
  }
  getItem(key: string) {
    if (this.failReads) throw new Error("storage unavailable");
    return this.values.get(key) ?? null;
  }
  key(index: number) {
    return Array.from(this.values.keys())[index] ?? null;
  }
  removeItem(key: string) {
    this.values.delete(key);
  }
  setItem(key: string, value: string) {
    if (this.failWrites) throw new Error("quota exceeded");
    this.values.set(key, String(value));
  }
  peek(key: string) {
    return this.values.get(key) ?? null;
  }
}

function stateWithApp(instanceId = "cinst_1"): WorkspaceState {
  return openApp(initialWorkspaceState(), instanceId);
}

const keysOf = (tabs: { key: string }[]) => tabs.map((tab) => tab.key);

describe("workspace state — the initial layout", () => {
  it("starts with the four presets pinned and Library selected", () => {
    const state = initialWorkspaceState();
    expect(state.version).toBe(1);
    expect(keysOf(orderedTabs(state))).toEqual([
      LIBRARY_TAB_KEY,
      DATA_TAB_KEY,
      MAIL_TAB_KEY,
      SETTINGS_TAB_KEY,
    ]);
    expect(orderedTabs(state).every((tab) => tab.pinned)).toBe(true);
    expect(state.selected).toBe(LIBRARY_TAB_KEY);
    expect(state.railExpanded).toBe(false);
    expect(state.embed).toEqual({});
    // Ato Mail is an app preset: its Instance is not known until the host says.
    expect(findTab(state, MAIL_TAB_KEY)?.kind).toBe("app");
    expect(findTab(state, MAIL_TAB_KEY)?.ref).toBe("");
  });
});

describe("workspace state — opening and selecting apps", () => {
  it("adds an app tab to the open group and selects it", () => {
    const state = openApp(initialWorkspaceState(), "cinst_1");
    const tab = findTab(state, "cinst_1")!;
    expect(tab.kind).toBe("app");
    expect(tab.ref).toBe("cinst_1");
    expect(tab.pinned).toBe(false);
    expect(state.selected).toBe("cinst_1");
    expect(keysOf(tabsOfGroup(state, false))).toEqual(["cinst_1"]);
    // It sorts after the pinned presets.
    expect(keysOf(orderedTabs(state)).at(-1)).toBe("cinst_1");
  });

  it("selects the existing tab instead of adding a duplicate", () => {
    const once = stateWithApp("cinst_1");
    const twice = openApp(selectTab(once, LIBRARY_TAB_KEY), "cinst_1");
    expect(tabsOfGroup(twice, false)).toHaveLength(1);
    expect(twice.selected).toBe("cinst_1");
  });

  it("selects the Ato Mail preset when its Instance is opened from the Library", () => {
    const withMail = setPresetInstance(
      initialWorkspaceState(),
      MAIL_TAB_KEY,
      "cinst_mail",
    );
    const opened = openApp(withMail, "cinst_mail");
    expect(opened.selected).toBe(MAIL_TAB_KEY);
    expect(findTab(opened, "cinst_mail")).toBeUndefined();
  });

  it("refuses an empty instance id", () => {
    expect(openApp(initialWorkspaceState(), "  ")).toEqual(
      initialWorkspaceState(),
    );
  });

  it("selects only a tab that exists", () => {
    const state = initialWorkspaceState();
    expect(selectTab(state, "nope").selected).toBe(LIBRARY_TAB_KEY);
    expect(selectTab(state, DATA_TAB_KEY).selected).toBe(DATA_TAB_KEY);
  });
});

describe("workspace state — closing", () => {
  it("closes the selected app tab and returns to the Library", () => {
    const withApp = stateWithApp("cinst_1");
    const closed = closeTab(withApp, "cinst_1");
    expect(findTab(closed, "cinst_1")).toBeUndefined();
    // The tab wanted nothing stopped; it only gives up its place — and the
    // workspace returns to the dashboard, the screen every workspace has.
    expect(closed.selected).toBe(LIBRARY_TAB_KEY);
  });

  it("returns to the Library even when the closed tab had a neighbour", () => {
    const twoApps = openApp(stateWithApp("cinst_1"), "cinst_2");
    expect(twoApps.selected).toBe("cinst_2");
    // The app tab on its left is not where the person is going: closing the
    // open app lands on the dashboard, whatever sat beside it.
    const closed = closeTab(twoApps, "cinst_2");
    expect(closed.selected).toBe(LIBRARY_TAB_KEY);
    expect(findTab(closed, "cinst_1")).toBeTruthy();
  });

  it("keeps the selection when another tab closes", () => {
    let state = stateWithApp("cinst_1");
    state = selectTab(state, LIBRARY_TAB_KEY);
    state = openApp(state, "cinst_2");
    state = selectTab(state, "cinst_1");
    const closed = closeTab(state, "cinst_2");
    expect(closed.selected).toBe("cinst_1");
  });

  it("never closes a builtin preset", () => {
    for (const key of [LIBRARY_TAB_KEY, DATA_TAB_KEY, SETTINGS_TAB_KEY]) {
      const state = initialWorkspaceState();
      expect(closeTab(state, key)).toBe(state);
    }
  });

  it("leaves the embed preference alone: closing a tab is not stopping anything", () => {
    const refused = setEmbedMode(stateWithApp("cinst_1"), "cinst_1", "browser");
    const closed = closeTab(refused, "cinst_1");
    expect(embedModeOf(closed, "cinst_1")).toBe("browser");
  });
});

describe("workspace state — pinned and open groups", () => {
  it("pins an app into the pinned group and unpins a preset out of it", () => {
    const withApp = stateWithApp("cinst_1");
    const pinned = pinTab(withApp, "cinst_1");
    expect(findTab(pinned, "cinst_1")?.pinned).toBe(true);
    expect(keysOf(tabsOfGroup(pinned, true))).toEqual([
      LIBRARY_TAB_KEY,
      DATA_TAB_KEY,
      MAIL_TAB_KEY,
      SETTINGS_TAB_KEY,
      "cinst_1",
    ]);
    const unpinned = unpinTab(pinned, MAIL_TAB_KEY);
    expect(findTab(unpinned, MAIL_TAB_KEY)?.pinned).toBe(false);
    // The app was pinned above, so unpinning the preset leaves it alone.
    expect(keysOf(tabsOfGroup(unpinned, false))).toEqual([MAIL_TAB_KEY]);
    // Unpinning is a rearrangement, not a selection.
    expect(unpinned.selected).toBe("cinst_1");
  });

  it("is a no-op when the tab is already in the requested group", () => {
    const state = initialWorkspaceState();
    expect(pinTab(state, LIBRARY_TAB_KEY)).toBe(state);
    expect(unpinTab(state, LIBRARY_TAB_KEY).selected).toBe(LIBRARY_TAB_KEY);
  });

  it("re-adds a removed preset as pinned", () => {
    const withoutMail = closeTab(stateWithApp("cinst_1"), "cinst_1");
    const closedMail = closeTab({ ...withoutMail, selected: MAIL_TAB_KEY }, MAIL_TAB_KEY);
    expect(findTab(closedMail, MAIL_TAB_KEY)).toBeUndefined();
    const restored = reAddPreset(closedMail, MAIL_TAB_KEY);
    expect(findTab(restored, MAIL_TAB_KEY)).toMatchObject({
      kind: "app",
      pinned: true,
    });
    expect(reAddPreset(restored, MAIL_TAB_KEY)).toBe(restored);
  });
});

describe("workspace state — moving", () => {
  it("moves a tab within its group and renumbers the rail densely", () => {
    let state = initialWorkspaceState();
    state = moveTab(state, LIBRARY_TAB_KEY, 2);
    expect(keysOf(tabsOfGroup(state, true))).toEqual([
      DATA_TAB_KEY,
      MAIL_TAB_KEY,
      LIBRARY_TAB_KEY,
      SETTINGS_TAB_KEY,
    ]);
    expect(tabsOfGroup(state, true).map((tab) => tab.order)).toEqual([0, 1, 2, 3]);
  });

  it("clamps the destination and ignores a missing tab", () => {
    const state = initialWorkspaceState();
    const moved = moveTab(state, SETTINGS_TAB_KEY, 99);
    expect(keysOf(tabsOfGroup(moved, true)).at(-1)).toBe(SETTINGS_TAB_KEY);
    expect(moveTab(state, "nope", 0)).toBe(state);
    expect(moveTab(state, DATA_TAB_KEY, 1)).toBe(state);
  });
});

describe("workspace state — restoring the rail", () => {
  it("keeps the expanded flag", () => {
    const expanded = setRailExpanded(initialWorkspaceState(), true);
    expect(expanded.railExpanded).toBe(true);
    expect(setRailExpanded(expanded, true)).toBe(expanded);
  });
});

describe("workspace state — the URL", () => {
  it("maps the routes the shell already has onto their tabs", () => {
    expect(tabKeyFromRoute("/")).toBe(LIBRARY_TAB_KEY);
    expect(tabKeyFromRoute("/apps/import")).toBe(LIBRARY_TAB_KEY);
    expect(tabKeyFromRoute("/apps/open?host=mail")).toBe(LIBRARY_TAB_KEY);
    expect(tabKeyFromRoute("/runners")).toBe(LIBRARY_TAB_KEY);
    expect(tabKeyFromRoute("/settings")).toBe(SETTINGS_TAB_KEY);
    expect(tabKeyFromRoute("/settings/teams/org_1")).toBe(SETTINGS_TAB_KEY);
    expect(tabKeyFromRoute("/w/data")).toBe(DATA_TAB_KEY);
    expect(tabKeyFromRoute("/w/mail")).toBe(MAIL_TAB_KEY);
    expect(tabKeyFromRoute("/w/cinst%2F1")).toBe("cinst/1");
  });

  it("refuses an address that names no tab", () => {
    expect(tabKeyFromRoute("/w/")).toBeNull();
    expect(tabKeyFromRoute("/w/a/b")).toBeNull();
  });

  it("gives every tab an address, with Library on the home address", () => {
    expect(routeForTabKey(LIBRARY_TAB_KEY)).toBe("/");
    expect(routeForTabKey(SETTINGS_TAB_KEY)).toBe("/settings");
    expect(routeForTabKey(DATA_TAB_KEY)).toBe("/w/data");
    expect(routeForTabKey("cinst/1")).toBe("/w/cinst%2F1");
    expect(tabKeyFromRoute(routeForTabKey("cinst_1"))).toBe("cinst_1");
  });
});

describe("workspace state — reconciling with the Library", () => {
  it("drops tabs whose Instance is gone and falls back from the selection", () => {
    const state = selectTab(
      openApp(stateWithApp("cinst_1"), "cinst_2"),
      "cinst_1",
    );
    const reconciled = reconcileTabs(state, new Set(["cinst_2"]));
    expect(findTab(reconciled, "cinst_1")).toBeUndefined();
    expect(findTab(reconciled, "cinst_2")).toBeTruthy();
    // The selected tab was the one that disappeared: the rail falls back to
    // its first tab rather than keeping a selection nothing can show.
    expect(reconciled.selected).toBe(LIBRARY_TAB_KEY);
  });

  it("keeps the presets even when an Instance behind one is unusable", () => {
    const withMail = setPresetInstance(
      initialWorkspaceState(),
      MAIL_TAB_KEY,
      "cinst_mail",
    );
    const reconciled = reconcileTabs(withMail, new Set());
    expect(findTab(reconciled, MAIL_TAB_KEY)).toBeTruthy();
  });

  it("returns the same state when nothing was dropped", () => {
    const state = stateWithApp("cinst_1");
    expect(reconcileTabs(state, new Set(["cinst_1"]))).toBe(state);
  });
});

describe("workspace state — persistence", () => {
  it("round-trips a layout under a key that names the account", () => {
    const storage = new MemoryStorage();
    const state = setRailExpanded(stateWithApp("cinst_1"), true);
    writeWorkspaceState("u1", state, storage);
    expect(storage.peek(workspaceStorageKey("u1"))).toBeTruthy();
    expect(workspaceStorageKey("u1").startsWith(WORKSPACE_STORAGE_PREFIX)).toBe(true);
    expect(workspaceStorageKey("u1")).not.toBe(workspaceStorageKey("u2"));
    expect(readWorkspaceState("u1", storage)).toEqual(state);
    // Another account on the same browser does not see this layout.
    expect(readWorkspaceState("u2", storage)).toEqual(initialWorkspaceState());
  });

  it("is the initial layout when nothing was saved", () => {
    const storage = new MemoryStorage();
    expect(readWorkspaceState("u1", storage)).toEqual(initialWorkspaceState());
  });

  it("is the initial layout when the saved value is unreadable", () => {
    const storage = new MemoryStorage();
    for (const raw of ["not json", "{}", "[]", "null", '{"version":2}']) {
      storage.setItem(workspaceStorageKey("u1"), raw);
      expect(readWorkspaceState("u1", storage)).toEqual(initialWorkspaceState());
    }
  });

  it("drops a stored state from another version", () => {
    const storage = new MemoryStorage();
    const state = initialWorkspaceState();
    storage.setItem(
      workspaceStorageKey("u1"),
      JSON.stringify({ ...state, version: 2 }),
    );
    expect(readWorkspaceState("u1", storage)).toEqual(initialWorkspaceState());
  });

  it("is the initial layout when the saved state lost the Library", () => {
    const storage = new MemoryStorage();
    const state = initialWorkspaceState();
    storage.setItem(
      workspaceStorageKey("u1"),
      JSON.stringify({
        ...state,
        tabs: state.tabs.filter((tab) => tab.key !== LIBRARY_TAB_KEY),
      }),
    );
    expect(readWorkspaceState("u1", storage)).toEqual(initialWorkspaceState());
  });

  it("drops individually unreadable tabs, keeps the rest", () => {
    const storage = new MemoryStorage();
    const state = initialWorkspaceState();
    storage.setItem(
      workspaceStorageKey("u1"),
      JSON.stringify({
        ...state,
        tabs: [
          ...state.tabs,
          { key: "broken", kind: "app" },
          { key: "unknown-builtin", kind: "builtin", ref: "unknown-builtin", pinned: true, order: 9 },
          { key: "cinst_1", kind: "app", ref: "cinst_1", pinned: false, order: 4 },
          { key: "cinst_1", kind: "app", ref: "cinst_1", pinned: false, order: 5 },
        ],
        selected: "cinst_1",
      }),
    );
    const restored = readWorkspaceState("u1", storage);
    expect(keysOf(orderedTabs(restored))).toEqual([
      LIBRARY_TAB_KEY,
      DATA_TAB_KEY,
      MAIL_TAB_KEY,
      SETTINGS_TAB_KEY,
      "cinst_1",
    ]);
    expect(restored.selected).toBe("cinst_1");
  });

  it("falls back to Library when the saved selection names no tab", () => {
    const storage = new MemoryStorage();
    const state = initialWorkspaceState();
    storage.setItem(
      workspaceStorageKey("u1"),
      JSON.stringify({ ...state, selected: "gone" }),
    );
    expect(readWorkspaceState("u1", storage).selected).toBe(LIBRARY_TAB_KEY);
  });

  it("is unbreakable when storage throws", () => {
    const storage = new MemoryStorage();
    storage.failReads = true;
    storage.failWrites = true;
    expect(readWorkspaceState("u1", storage)).toEqual(initialWorkspaceState());
    expect(() =>
      writeWorkspaceState("u1", initialWorkspaceState(), storage),
    ).not.toThrow();
  });

  it("sanitizes every embed mode it is given", () => {
    const state = initialWorkspaceState();
    const sanitized = sanitizeWorkspaceState({
      ...state,
      embed: { cinst_1: "browser", cinst_2: "frame", cinst_3: "weird" },
    })!;
    expect(sanitized.embed).toEqual({
      cinst_1: "browser",
      cinst_2: "frame",
    });
    expect(sanitizeWorkspaceState({ ...state, embed: "nope" })).toBeNull();
  });

  it("keeps the selection when it names a tab", () => {
    const state = initialWorkspaceState();
    expect(sanitizeWorkspaceState({ ...state, selected: DATA_TAB_KEY })?.selected).toBe(DATA_TAB_KEY);
  });

  it("keeps the Ato Mail preset's assigned Instance", () => {
    const storage = new MemoryStorage();
    const state = setPresetInstance(
      initialWorkspaceState(),
      MAIL_TAB_KEY,
      "cinst_mail",
    );
    writeWorkspaceState("u1", state, storage);
    const restored = readWorkspaceState("u1", storage);
    expect(findTab(restored, MAIL_TAB_KEY)?.ref).toBe("cinst_mail");
  });

  it("does not use a storage it cannot reach", () => {
    expect(readWorkspaceState("u1", null)).toEqual(initialWorkspaceState());
    expect(() =>
      writeWorkspaceState("u1", initialWorkspaceState(), null),
    ).not.toThrow();
  });

  it("names the selected tab in the state it restores", () => {
    const state = stateWithApp("cinst_1");
    expect(selectedTab(state)?.key).toBe("cinst_1");
  });
});
