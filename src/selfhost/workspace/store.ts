/**
 * The live workspace state for this document.
 *
 * The desktop rail, the tab panels and the Library's tile opens all read and
 * change one state, so it lives here rather than in any one component. It is
 * also the seam the Library needs: the tile's open is claimed by the installed
 * extension, which has no access to the shell's props, so it calls
 * `openAppFromLibrary` and the store follows the tab to its address.
 *
 * It is not a server store. Nothing here is sent to the API; the only durable
 * copy is this browser's localStorage, per account.
 */
import {
  closeTab as closeTabState,
  embedModeOf,
  findTab,
  initialWorkspaceState,
  isPresetTabKey,
  moveTab as moveTabState,
  openApp,
  pinTab as pinTabState,
  readWorkspaceState,
  reAddPreset,
  reconcileTabs,
  routeForTabKey,
  selectTab,
  setEmbedMode,
  setPresetInstance,
  setRailExpanded as setRailExpandedState,
  unpinTab as unpinTabState,
  writeWorkspaceState,
  type PresetTabKey,
  type WorkspaceEmbedMode,
  type WorkspaceState,
} from "./model";

let state: WorkspaceState = initialWorkspaceState();
let accountId: string | null = null;
let navigator: ((route: string) => void) | null = null;
const listeners = new Set<() => void>();

export function getWorkspaceState(): WorkspaceState {
  return state;
}

export function subscribeWorkspace(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function notify(): void {
  for (const listener of [...listeners]) listener();
}

/** The shell owns navigation; the store asks it to follow a selection change. */
export function setWorkspaceNavigator(
  navigate: ((route: string) => void) | null,
): void {
  navigator = navigate;
}

/**
 * Load the state for the signed-in account. Called by the workspace shell once
 * the session resolves, and again when a different account signs in.
 */
export function attachWorkspaceAccount(nextAccountId: string): void {
  if (!nextAccountId || accountId === nextAccountId) return;
  accountId = nextAccountId;
  state = readWorkspaceState(nextAccountId);
  notify();
}

/** The person signed out: the shell is going away, and no state is theirs. */
export function detachWorkspaceAccount(): void {
  accountId = null;
  state = initialWorkspaceState();
  notify();
}

function commit(next: WorkspaceState, followSelection: boolean): void {
  if (next === state) return;
  const previous = state;
  state = next;
  if (accountId) writeWorkspaceState(accountId, state);
  notify();
  if (
    followSelection &&
    next.selected !== previous.selected &&
    findTab(next, next.selected)
  ) {
    navigator?.(routeForTabKey(next.selected));
  }
}

/** A Library tile opened an app: add it (or select its tab) and follow it. */
export function openAppFromLibrary(instanceId: string): void {
  commit(openApp(state, instanceId), true);
}

/** The person chose a tab in the rail. */
export function selectWorkspaceTab(key: string): void {
  commit(selectTab(state, key), true);
}

export function closeWorkspaceTab(key: string): void {
  commit(closeTabState(state, key), true);
}

export function pinWorkspaceTab(key: string): void {
  commit(pinTabState(state, key), false);
}

export function unpinWorkspaceTab(key: string): void {
  commit(unpinTabState(state, key), false);
}

export function moveWorkspaceTab(key: string, toIndex: number): void {
  commit(moveTabState(state, key, toIndex), false);
}

export function setWorkspaceRailExpanded(expanded: boolean): void {
  commit(setRailExpandedState(state, expanded), false);
}

export function rememberWorkspaceEmbed(
  instanceId: string,
  mode: WorkspaceEmbedMode,
): void {
  commit(setEmbedMode(state, instanceId, mode), false);
}

export function workspaceEmbedMode(instanceId: string): WorkspaceEmbedMode {
  return embedModeOf(state, instanceId);
}

/**
 * Route-driven selection. The URL is the authority on a direct visit, Back and
 * Forward, so this never navigates: the address bar already says where we are.
 */
export function selectWorkspaceTabFromRoute(key: string): void {
  commit(selectTab(state, key), false);
}

/** A direct /w/<instance> address opened an app that was not on the rail yet. */
export function openAppForRoute(instanceId: string): void {
  commit(openApp(state, instanceId), false);
}

/** A direct /w/<preset> address for a preset that was closed. */
export function reAddPresetForRoute(key: PresetTabKey): void {
  const added = reAddPreset(state, key);
  if (added === state) return;
  commit({ ...added, selected: key }, false);
}

/** The host said which Instance the Ato Mail preset is. */
export function setWorkspacePresetInstance(
  key: PresetTabKey,
  instanceId: string,
): void {
  commit(setPresetInstance(state, key, instanceId), false);
}

/** The Library listing resolved: drop tabs of Instances this person lost. */
export function reconcileWorkspaceTabs(
  usableInstanceIds: ReadonlySet<string>,
): void {
  commit(reconcileTabs(state, usableInstanceIds), false);
}

/** A route that names a preset rather than an Instance. */
export function presetKeyForRoute(key: string): PresetTabKey | null {
  return isPresetTabKey(key) ? key : null;
}

/**
 * Test seam: forget the account, the saved state and any subscribed shell, so a
 * suite that mounts the workspace repeatedly starts from a first visit.
 */
export function resetWorkspaceStoreForTests(): void {
  state = initialWorkspaceState();
  accountId = null;
  navigator = null;
  listeners.clear();
}
