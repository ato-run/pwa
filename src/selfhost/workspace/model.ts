/**
 * The workspace's tab state.
 *
 * One model, shared by the desktop rail and (later) the mobile Dock and switch
 * sheet: tabs are a person's own arrangement of this installation's apps, and
 * nothing here is shared through a Space. It is pure — no DOM, no storage, no
 * fetch — so every operation is unit-tested on its own and the caller decides
 * when the state is persisted and when the URL follows the selection.
 *
 * A tab is not a Run. Selecting, restoring or closing a tab never starts or
 * stops anything; only the app pane's own explicit action does.
 */

export type WorkspaceTabKind = "builtin" | "app";

/** Whether an app tab may embed its app or only offer the browser fallback. */
export type WorkspaceEmbedMode = "frame" | "browser";

export interface WorkspaceTab {
  /**
   * Stable identity. A builtin tab uses its preset key ("library", "data",
   * "settings"); an app tab uses its Instance ID. The Ato Mail preset keeps
   * the fixed key "mail" because which Instance it is can arrive later.
   */
  key: string;
  kind: WorkspaceTabKind;
  /** "library" | "data" | "settings" for builtins; the Instance ID for an app. */
  ref: string;
  pinned: boolean;
  /** Position within its group; lower first. */
  order: number;
}

export interface WorkspaceState {
  version: 1;
  tabs: WorkspaceTab[];
  /** The selected tab's key. Always names one of `tabs`. */
  selected: string;
  /** Icon-only by default; the toggle shows the names. */
  railExpanded: boolean;
  /** Per Instance: whether it embedded here before, or only opened in a browser. */
  embed: Record<string, WorkspaceEmbedMode>;
}

export const WORKSPACE_STATE_VERSION = 1 as const;

export const LIBRARY_TAB_KEY = "library";
export const DATA_TAB_KEY = "data";
export const MAIL_TAB_KEY = "mail";
export const SETTINGS_TAB_KEY = "settings";

/** The tabs the installation starts with, in this order, all pinned. */
export const PRESET_TAB_KEYS = [
  LIBRARY_TAB_KEY,
  DATA_TAB_KEY,
  MAIL_TAB_KEY,
  SETTINGS_TAB_KEY,
] as const;

export type PresetTabKey = (typeof PRESET_TAB_KEYS)[number];

/** English source labels; the rail translates them where it draws them. */
export const PRESET_TAB_LABELS: Record<PresetTabKey, string> = {
  [LIBRARY_TAB_KEY]: "Library",
  [DATA_TAB_KEY]: "Data",
  [MAIL_TAB_KEY]: "Ato Mail",
  [SETTINGS_TAB_KEY]: "Settings",
};

export function isPresetTabKey(key: string): key is PresetTabKey {
  return (PRESET_TAB_KEYS as readonly string[]).includes(key);
}

/** A preset's tab kind: everything but Ato Mail is a builtin screen. */
export function presetTabKind(key: PresetTabKey): WorkspaceTabKind {
  return key === MAIL_TAB_KEY ? "app" : "builtin";
}

function tab(
  key: string,
  kind: WorkspaceTabKind,
  ref: string,
  pinned: boolean,
  order: number,
): WorkspaceTab {
  return { key, kind, ref, pinned, order };
}

/**
 * The first visit's arrangement: Library, Data, Ato Mail and Settings,
 * pinned, with Library selected. Rail collapsed (icons only).
 */
export function initialWorkspaceState(): WorkspaceState {
  return {
    version: WORKSPACE_STATE_VERSION,
    tabs: [
      tab(LIBRARY_TAB_KEY, "builtin", LIBRARY_TAB_KEY, true, 0),
      tab(DATA_TAB_KEY, "builtin", DATA_TAB_KEY, true, 1),
      // The Mail preset exists before the host has said which Instance it is;
      // its ref is filled in when the installation answers.
      tab(MAIL_TAB_KEY, "app", "", true, 2),
      tab(SETTINGS_TAB_KEY, "builtin", SETTINGS_TAB_KEY, true, 3),
    ],
    selected: LIBRARY_TAB_KEY,
    railExpanded: false,
    embed: {},
  };
}

export function findTab(
  state: WorkspaceState,
  key: string,
): WorkspaceTab | undefined {
  return state.tabs.find((entry) => entry.key === key);
}

export function selectedTab(state: WorkspaceState): WorkspaceTab | undefined {
  return findTab(state, state.selected);
}

/** The tabs of one group, in their order. */
export function tabsOfGroup(
  state: WorkspaceState,
  pinned: boolean,
): WorkspaceTab[] {
  return state.tabs
    .filter((entry) => entry.pinned === pinned)
    .sort((left, right) => left.order - right.order);
}

/** Pinned tabs first, then the open ones, each in its own order. */
export function orderedTabs(state: WorkspaceState): WorkspaceTab[] {
  return [...tabsOfGroup(state, true), ...tabsOfGroup(state, false)];
}

/** How many pinned tabs the mobile Dock shows beside 「すべて」. */
export const DOCK_TAB_LIMIT = 3;

/**
 * The tabs the mobile Dock draws: the first pinned ones, in the person's own
 * order. The rest are one tap away in the switch sheet, so the Dock never
 * grows with the workspace.
 */
export function dockTabs(state: WorkspaceState): WorkspaceTab[] {
  return tabsOfGroup(state, true).slice(0, DOCK_TAB_LIMIT);
}

/** Whether this Instance was refused embedding, so the browser fallback is used. */
export function embedModeOf(
  state: WorkspaceState,
  instanceId: string,
): WorkspaceEmbedMode {
  return state.embed[instanceId] ?? "frame";
}

/**
 * Give every tab a fresh order: pinned group first, then open apps, each group
 * in its current order. Keeping the stored `order` dense means an operation
 * never has to reason about gaps left by a previous one.
 */
function normalized(tabs: readonly WorkspaceTab[]): WorkspaceTab[] {
  const pinned = tabs
    .filter((entry) => entry.pinned)
    .sort((left, right) => left.order - right.order);
  const open = tabs
    .filter((entry) => !entry.pinned)
    .sort((left, right) => left.order - right.order);
  return [...pinned, ...open].map((entry, index) => ({
    ...entry,
    order: index,
  }));
}

/** Commit tabs, keeping a selection that still names a tab. */
function commit(
  state: WorkspaceState,
  tabs: readonly WorkspaceTab[],
  selected: string = state.selected,
): WorkspaceState {
  const next = normalized(tabs);
  const nextSelected = next.some((entry) => entry.key === selected)
    ? selected
    : (next[0]?.key ?? LIBRARY_TAB_KEY);
  return { ...state, tabs: next, selected: nextSelected };
}

function nextOrder(tabs: readonly WorkspaceTab[], pinned: boolean): number {
  const group = tabs.filter((entry) => entry.pinned === pinned);
  return group.length === 0
    ? 0
    : Math.max(...group.map((entry) => entry.order)) + 1;
}

/** Whether an app tab is one of the installation's presets rather than opened. */
export function isPresetTab(tab: WorkspaceTab): boolean {
  return isPresetTabKey(tab.key);
}

export function selectTab(state: WorkspaceState, key: string): WorkspaceState {
  if (!findTab(state, key) || state.selected === key) return state;
  return { ...state, selected: key };
}

/**
 * Open an app in a tab and select it. Opening the Ato Mail preset's Instance
 * from the Library selects the preset tab instead of adding a duplicate.
 */
export function openApp(state: WorkspaceState, instanceId: string): WorkspaceState {
  const id = instanceId.trim();
  if (!id) return state;
  const existing =
    findTab(state, id) ??
    state.tabs.find((entry) => entry.kind === "app" && entry.ref === id);
  if (existing) return selectTab(state, existing.key);
  const opened = [
    ...state.tabs,
    tab(id, "app", id, false, nextOrder(state.tabs, false)),
  ];
  return commit(state, opened, id);
}

/**
 * Put one of the installation's presets back on the rail. A preset that is
 * already there is left alone (the selection then follows it separately).
 */
export function reAddPreset(
  state: WorkspaceState,
  key: PresetTabKey,
): WorkspaceState {
  if (findTab(state, key)) return state;
  const added = [
    ...state.tabs,
    tab(
      key,
      presetTabKind(key),
      key === MAIL_TAB_KEY ? "" : key,
      true,
      nextOrder(state.tabs, true),
    ),
  ];
  return commit(state, added);
}

/**
 * Close an app tab. Closing a tab never stops the Run behind it, so no API is
 * called here — the tab is only this person's view. Builtin screens are the
 * installation's, not a view, and are not closable.
 *
 * Closing the selected app returns to the Library — the home dashboard, the
 * screen every workspace has — rather than a neighbour tab: the person is
 * through with the app, and the dashboard is where a tab is chosen from. A tab
 * closed in the background changes nothing else.
 */
export function closeTab(state: WorkspaceState, key: string): WorkspaceState {
  const target = findTab(state, key);
  if (!target || target.kind !== "app") return state;
  const remaining = state.tabs.filter((entry) => entry.key !== key);
  const nextSelected =
    state.selected === key ? LIBRARY_TAB_KEY : state.selected;
  return commit(state, remaining, nextSelected);
}

/** Move a tab into the pinned group, at the end of it. */
export function pinTab(state: WorkspaceState, key: string): WorkspaceState {
  const target = findTab(state, key);
  if (!target || target.pinned) return state;
  const tabs = state.tabs.map((entry) =>
    entry.key === key
      ? { ...entry, pinned: true, order: nextOrder(state.tabs, true) }
      : entry,
  );
  return commit(state, tabs);
}

/** Move a pinned tab into the open group, at the end of it. */
export function unpinTab(state: WorkspaceState, key: string): WorkspaceState {
  const target = findTab(state, key);
  if (!target || !target.pinned) return state;
  const tabs = state.tabs.map((entry) =>
    entry.key === key
      ? { ...entry, pinned: false, order: nextOrder(state.tabs, false) }
      : entry,
  );
  return commit(state, tabs);
}

/**
 * Move a tab to `toIndex` within its own group. Dragging and the keyboard
 * alternative both end here; moving across groups is what pin/unpin is for.
 */
export function moveTab(
  state: WorkspaceState,
  key: string,
  toIndex: number,
): WorkspaceState {
  const target = findTab(state, key);
  if (!target) return state;
  const group = tabsOfGroup(state, target.pinned);
  const from = group.findIndex((entry) => entry.key === key);
  if (from < 0) return state;
  const to = Math.max(0, Math.min(Math.trunc(toIndex), group.length - 1));
  if (to === from) return state;
  const reordered = [...group];
  const [moved] = reordered.splice(from, 1);
  reordered.splice(to, 0, moved);
  const orderByKey = new Map(
    reordered.map((entry, index) => [entry.key, index] as const),
  );
  const tabs = state.tabs.map((entry) =>
    orderByKey.has(entry.key)
      ? { ...entry, order: orderByKey.get(entry.key)! }
      : entry,
  );
  return commit(state, tabs);
}

export function setRailExpanded(
  state: WorkspaceState,
  expanded: boolean,
): WorkspaceState {
  if (state.railExpanded === expanded) return state;
  return { ...state, railExpanded: expanded };
}

/** Remember that this Instance can only be opened in a browser. */
export function setEmbedMode(
  state: WorkspaceState,
  instanceId: string,
  mode: WorkspaceEmbedMode,
): WorkspaceState {
  if (state.embed[instanceId] === mode) return state;
  return { ...state, embed: { ...state.embed, [instanceId]: mode } };
}

/** The Instance the Ato Mail preset names, once the host has said. */
export function setPresetInstance(
  state: WorkspaceState,
  key: PresetTabKey,
  instanceId: string,
): WorkspaceState {
  const target = findTab(state, key);
  if (!target || target.ref === instanceId) return state;
  return {
    ...state,
    tabs: state.tabs.map((entry) =>
      entry.key === key ? { ...entry, ref: instanceId } : entry,
    ),
  };
}

/**
 * Drop tabs whose Instance is gone or no longer usable. Run after the Library
 * listing resolves: a tab is a view of an Instance, so an Instance this person
 * cannot use any more has no tab. The Ato Mail preset is kept — the tab then
 * says what is missing instead of disappearing. Returns the same state when
 * nothing changed, so the caller can skip a write.
 */
export function reconcileTabs(
  state: WorkspaceState,
  usableInstanceIds: ReadonlySet<string>,
): WorkspaceState {
  const seenRefs = new Set<string>();
  const kept = state.tabs.filter((entry) => {
    if (entry.key === MAIL_TAB_KEY) return true;
    if (entry.kind !== "app") return true;
    if (seenRefs.has(entry.ref)) return false;
    if (!usableInstanceIds.has(entry.ref)) return false;
    seenRefs.add(entry.ref);
    return true;
  });
  if (kept.length === state.tabs.length) return state;
  return commit(state, kept);
}

/** The tab a route names: Settings for /settings/*, its key for /w/<key>, Library otherwise. */
export function tabKeyFromRoute(route: string): string | null {
  const path = route.split("?")[0].split("#")[0];
  if (path === "/settings" || path.startsWith("/settings/")) {
    return SETTINGS_TAB_KEY;
  }
  if (path.startsWith("/w/")) {
    const raw = path.slice("/w/".length).replace(/\/+$/, "");
    if (!raw || raw.includes("/")) return null;
    try {
      return decodeURIComponent(raw);
    } catch {
      return null;
    }
  }
  // Every other screen this shell draws is part of the Library: the app
  // import page, an app's own actions and the Library itself.
  return LIBRARY_TAB_KEY;
}

/** Where selecting a tab goes. Library keeps the home address. */
export function routeForTabKey(key: string): string {
  if (key === LIBRARY_TAB_KEY) return "/";
  if (key === SETTINGS_TAB_KEY) return "/settings";
  return `/w/${encodeURIComponent(key)}`;
}

/* ── Persistence ──────────────────────────────────────────────────────────
 *
 * Per account on this browser, under a key that names the account. Every read
 * and write is best effort: private mode, a full disk and another person's
 * older build all mean the initial layout, never a broken screen.
 */

export const WORKSPACE_STORAGE_PREFIX = "ato.workspace.v1:";

export function workspaceStorageKey(accountId: string): string {
  return WORKSPACE_STORAGE_PREFIX + accountId;
}

function defaultStorage(): Storage | null {
  try {
    return typeof window !== "undefined" && window.localStorage
      ? window.localStorage
      : null;
  } catch {
    return null;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

/** One stored tab, or null when it is not a tab this build understands. */
function sanitizeTab(value: unknown): WorkspaceTab | null {
  if (!isRecord(value)) return null;
  const { key, kind, ref, pinned, order } = value;
  if (typeof key !== "string" || !key) return null;
  if (kind !== "builtin" && kind !== "app") return null;
  if (typeof ref !== "string") return null;
  if (typeof pinned !== "boolean") return null;
  if (typeof order !== "number" || !Number.isFinite(order)) return null;
  if (kind === "builtin") {
    // The builtin screens are fixed: an unknown or missing ref would be a tab
    // this build cannot draw, so it is not restored.
    if (!isPresetTabKey(key) || presetTabKind(key) !== "builtin") return null;
    if (ref !== key) return null;
  }
  return { key, kind, ref, pinned, order };
}

function sanitizeEmbed(value: unknown): Record<string, WorkspaceEmbedMode> | null {
  if (!isRecord(value)) return null;
  const embed: Record<string, WorkspaceEmbedMode> = {};
  for (const [instanceId, mode] of Object.entries(value)) {
    if (!instanceId) continue;
    if (mode === "frame" || mode === "browser") embed[instanceId] = mode;
  }
  return embed;
}

/**
 * A stored state this build can draw, or null for anything unreadable, from
 * another version, or missing the Library the shell always has.
 */
export function sanitizeWorkspaceState(value: unknown): WorkspaceState | null {
  if (!isRecord(value)) return null;
  if (value.version !== WORKSPACE_STATE_VERSION) return null;
  if (!Array.isArray(value.tabs)) return null;
  if (typeof value.selected !== "string") return null;
  if (typeof value.railExpanded !== "boolean") return null;
  const embed = sanitizeEmbed(value.embed);
  if (!embed) return null;
  const seen = new Set<string>();
  const tabs: WorkspaceTab[] = [];
  for (const entry of value.tabs) {
    const tabValue = sanitizeTab(entry);
    if (!tabValue || seen.has(tabValue.key)) continue;
    seen.add(tabValue.key);
    tabs.push(tabValue);
  }
  if (!tabs.some((entry) => entry.key === LIBRARY_TAB_KEY)) return null;
  const ordered = normalized(tabs);
  const selected = ordered.some((entry) => entry.key === value.selected)
    ? value.selected
    : LIBRARY_TAB_KEY;
  return {
    version: WORKSPACE_STATE_VERSION,
    tabs: ordered,
    selected,
    railExpanded: value.railExpanded,
    embed,
  };
}

/** This account's saved layout, or the first visit's when there is nothing readable. */
export function readWorkspaceState(
  accountId: string,
  storage: Storage | null = defaultStorage(),
): WorkspaceState {
  if (!accountId || !storage) return initialWorkspaceState();
  try {
    const raw = storage.getItem(workspaceStorageKey(accountId));
    if (!raw) return initialWorkspaceState();
    return sanitizeWorkspaceState(JSON.parse(raw)) ?? initialWorkspaceState();
  } catch {
    return initialWorkspaceState();
  }
}

/** Save the layout. Never throws: an unwritable storage only costs the next reload. */
export function writeWorkspaceState(
  accountId: string,
  state: WorkspaceState,
  storage: Storage | null = defaultStorage(),
): void {
  if (!accountId || !storage) return;
  try {
    storage.setItem(workspaceStorageKey(accountId), JSON.stringify(state));
  } catch {
    // Private mode, quota, or a deliberately broken storage: the workspace
    // keeps working for this visit.
  }
}
