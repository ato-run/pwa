/**
 * The self-hosted workspace: the shared header, then a rail of tabs beside the
 * screen. Library, Data Explorer, Ato Mail and Settings are the installation's
 * presets; every other app opens a tab of its own, and the Library stays one
 * of the tabs instead of being the only screen.
 *
 * The model and the persistence live in \`./model\` and the live state in
 * \`./store\`; this component is the wiring between them, the Library listing,
 * the installation's presets and the URL. The hosted ato.run set installs no
 * workspace, so nothing here runs there.
 */
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { t, useLocale } from "@/i18n/locale";
import type { ShellWorkspaceProps } from "@/app/extensions/types";
import { listPersonalApps } from "@/components/personal-apps/computeClient";
import type { PersonalApp } from "@/components/personal-apps/types";
import {
  DATA_TAB_KEY,
  LIBRARY_TAB_KEY,
  MAIL_TAB_KEY,
  SETTINGS_TAB_KEY,
  embedModeOf,
  findTab,
  isPresetTabKey,
  selectedTab,
  tabKeyFromRoute,
  routeForTabKey,
  type PresetTabKey,
  type WorkspaceState,
  type WorkspaceTab,
} from "./model";
import {
  attachWorkspaceAccount,
  closeWorkspaceTab,
  detachWorkspaceAccount,
  getWorkspaceState,
  moveWorkspaceTab,
  openAppForRoute,
  openAppFromLibrary,
  pinWorkspaceTab,
  reAddPresetForRoute,
  reconcileWorkspaceTabs,
  rememberWorkspaceEmbed,
  selectWorkspaceTab,
  selectWorkspaceTabFromRoute,
  setWorkspaceNavigator,
  setWorkspacePresetInstance,
  setWorkspaceRailExpanded,
  subscribeWorkspace,
  unpinWorkspaceTab,
  presetKeyForRoute,
} from "./store";
import {
  EMPTY_WORKSPACE_PRESETS,
  loadWorkspacePresets,
  type WorkspacePresets,
} from "./presets";
import WorkspaceRail, { type WorkspaceRailApp } from "./WorkspaceRail";
import WorkspaceDock, {
  type WorkspaceDockLibraryApp,
} from "./WorkspaceDock";
import WorkspaceAppTab from "./WorkspaceAppTab";
import DataExplorer from "../data-explorer/DataExplorer";
import { useMobileWorkspace } from "./useMobileWorkspace";
import { workspacePanelDomId, workspaceTabDomId } from "./ids";
import "./workspace.css";

export type SelfhostWorkspaceProps = ShellWorkspaceProps & {
  /** Injected in tests. */
  fetch?: typeof fetch;
  loadPresets?: typeof loadWorkspacePresets;
};

/** An Instance is usable while it is an active one; anything else loses its tab. */
function isUsable(app: PersonalApp): boolean {
  return app.status === "active";
}

/** Whether the Library currently shows the app's process up. */
function isRunning(app: PersonalApp): boolean {
  return app.runtime_state === "ready" || app.runtime_state === "starting";
}

function LoadingPane() {
  useLocale();
  return (
    <p className="workspace-status" role="status">
      {t("Loading…")}
    </p>
  );
}

/**
 * The Data Explorer tab. The Explorer itself is a module of its own; this is
 * the one place it is wired to the workspace. Opening a Resource goes through
 * the workspace's existing open-app action (never a start or stop), and an
 * empty app chooser can send the person to the Library tab.
 */
function DataExplorerPane({
  fetch: doFetch,
  onOpenLibrary,
}: {
  fetch?: typeof fetch;
  onOpenLibrary: () => void;
}) {
  return (
    <div className="workspace-pane workspace-data-pane">
      <DataExplorer
        fetch={doFetch}
        onOpenApp={openAppFromLibrary}
        onOpenLibrary={onOpenLibrary}
      />
    </div>
  );
}

function MailPresetPane({
  state,
  mailInstanceId,
  apps,
  loading,
  isAdmin,
  onFrameRefused,
  onFrameAllowed,
}: {
  state: WorkspaceState;
  mailInstanceId: string | null;
  apps: ReadonlyMap<string, PersonalApp> | null;
  loading: boolean;
  isAdmin: boolean;
  onFrameRefused: (instanceId: string) => void;
  onFrameAllowed: (instanceId: string) => void;
}) {
  useLocale();
  if (loading) {
    return (
      <div className="workspace-pane">
        <h1 className="workspace-pane-title">{t("Ato Mail")}</h1>
        <LoadingPane />
      </div>
    );
  }
  const app = mailInstanceId ? apps?.get(mailInstanceId) ?? null : null;
  if (!app) {
    // No configured Instance, or one this person cannot use. The tab explains
    // what to do and never installs or starts anything.
    return (
      <div className="workspace-pane">
        <h1 className="workspace-pane-title">{t("Ato Mail")}</h1>
        <p className="workspace-guidance">
          {isAdmin
            ? t(
                "The Ato Mail app is not configured yet. An administrator sets it from the host's CLI.",
              )
            : t("Ask an administrator to enable Ato Mail.")}
        </p>
      </div>
    );
  }
  return (
    <WorkspaceAppTab
      app={app}
      embed={embedModeOf(state, app.instance_id)}
      running={isRunning(app)}
      onFrameRefused={onFrameRefused}
      onFrameAllowed={onFrameAllowed}
    />
  );
}

function MissingAppPane() {
  useLocale();
  return (
    <div className="workspace-pane">
      <p className="workspace-guidance">{t("This app isn't available.")}</p>
    </div>
  );
}

export default function SelfhostWorkspace({
  route,
  onNavigate,
  user,
  children,
  fetch: doFetch,
  loadPresets = loadWorkspacePresets,
}: SelfhostWorkspaceProps) {
  useLocale();
  const userId = user?.id ?? "";
  const state = useSyncExternalStore(
    subscribeWorkspace,
    getWorkspaceState,
    getWorkspaceState,
  );
  /** The Library's listing, as the API answers it (runtime state included). */
  const [instances, setInstances] = useState<PersonalApp[] | null>(null);
  const [presets, setPresets] = useState<WorkspacePresets>(
    EMPTY_WORKSPACE_PRESETS,
  );
  // 760px and below the workspace is a Dock and a switch sheet instead of the
  // rail. The tab state is the same one; only the chrome changes.
  const mobile = useMobileWorkspace();

  /** The account whose panels are mounted, and their keys in first-selected order. */
  const panels = useRef<{ account: string; keys: string[] }>({
    account: "",
    keys: [],
  });
  /** The last screen each routed tab (Library, Settings) saw at its address. */
  const routedScreens = useRef<
    Partial<Record<string, { route: string; screen: ReactNode }>>
  >({});

  // The shell is the navigation owner: the store asks it to follow a tab
  // selection that did not come from the URL (a Library tile, a close).
  useEffect(() => {
    setWorkspaceNavigator((target) => onNavigate(target));
    return () => setWorkspaceNavigator(null);
  }, [onNavigate]);

  // This document's state belongs to the signed-in account.
  useEffect(() => {
    if (!userId) return;
    attachWorkspaceAccount(userId);
    return () => detachWorkspaceAccount();
  }, [userId]);

  // App tabs need the Library listing: names, icons, whether the app is up, and
  // which Instances this person may still use. The launcher store strips
  // `runtime_state` on purpose (a cached snapshot must not claim a process is
  // up), so the workspace asks the same list the Library asks.
  const loadInstances = useCallback(async (signal: AbortSignal) => {
    try {
      const body = await listPersonalApps(signal);
      if (signal.aborted) return;
      setInstances(Array.isArray(body.instances) ? body.instances : []);
    } catch {
      if (!signal.aborted) setInstances((current) => current ?? []);
    }
  }, []);

  useEffect(() => {
    if (!userId) return;
    const controller = new AbortController();
    void loadInstances(controller.signal);
    return () => controller.abort();
  }, [loadInstances, userId]);

  // Selecting an app tab asks whether its process is up NOW, not when this
  // document loaded: a Run may have started or stopped in between.
  useEffect(() => {
    if (!userId) return;
    if (instances !== null && !route.startsWith("/w/")) return;
    const controller = new AbortController();
    void loadInstances(controller.signal);
    return () => controller.abort();
    // `instances` is read to decide, not to retrigger: the listing's own
    // arrival must not start another request.
  }, [loadInstances, route, userId]);

  // The installation names its presets (today: Ato Mail).
  useEffect(() => {
    const controller = new AbortController();
    void loadPresets({ fetch: doFetch, signal: controller.signal }).then(
      (next) => {
        if (!controller.signal.aborted) setPresets(next);
      },
    );
    return () => controller.abort();
  }, [doFetch, loadPresets]);

  useEffect(() => {
    if (presets.mail) setWorkspacePresetInstance(MAIL_TAB_KEY, presets.mail);
  }, [presets.mail]);

  const loading = instances === null;

  const apps = useMemo<ReadonlyMap<string, PersonalApp> | null>(() => {
    if (!instances) return null;
    const byId = new Map<string, PersonalApp>();
    for (const app of instances) byId.set(app.instance_id, app);
    return byId;
  }, [instances]);

  // 「その他のアプリ」 in the mobile switch sheet: the Library apps the person
  // may open that have no tab yet. The Ato Mail preset is already represented
  // by its own preset tab, so its Instance is not listed a second time.
  const libraryApps = useMemo<WorkspaceDockLibraryApp[]>(() => {
    if (!instances) return [];
    const tabbed = new Set(
      state.tabs
        .filter((entry) => entry.kind === "app" && entry.ref)
        .map((entry) => entry.ref),
    );
    const mailInstanceId =
      presets.mail || findTab(state, MAIL_TAB_KEY)?.ref || "";
    const rows = instances
      .filter((app) => isUsable(app) && !tabbed.has(app.instance_id))
      .filter((app) => !mailInstanceId || app.instance_id !== mailInstanceId)
      .map((app) => ({
        instanceId: app.instance_id,
        label: app.display_name,
        color: app.icon_color,
        glyph: app.icon_glyph,
        imagePath: app.icon_image_path,
        listingIconUrl: app.listing_icon_url,
      }));
    rows.sort((left, right) => left.label.localeCompare(right.label));
    return rows;
  }, [instances, presets.mail, state.tabs]);

  // Tabs of Instances this person cannot use any more are dropped; the Library
  // listing is what says which those are. An address naming a dropped tab has
  // nothing left to show, so it is replaced by the tab the rail falls back to.
  useEffect(() => {
    if (!instances) return;
    reconcileWorkspaceTabs(
      new Set(instances.filter(isUsable).map((app) => app.instance_id)),
    );
    const current = getWorkspaceState();
    const routeKey = tabKeyFromRoute(route);
    if (routeKey && current.selected !== routeKey) {
      onNavigate(routeForTabKey(current.selected), { replace: true });
    }
    // `route` is read to compare, not to retrigger: a route change is what the
    // route effect above handles, and re-running the reconciliation for it
    // would race that effect's own selection.
  }, [instances, onNavigate]);

  // The URL is the authority on a direct visit, Back and Forward. An address
  // for a tab that is not on the rail opens it (or puts the preset back).
  useEffect(() => {
    const key = tabKeyFromRoute(route);
    if (!key) return;
    if (findTab(getWorkspaceState(), key)) {
      selectWorkspaceTabFromRoute(key);
      return;
    }
    const preset = presetKeyForRoute(key);
    if (preset) reAddPresetForRoute(preset);
    else openAppForRoute(key);
    // `userId` matters: the state is loaded for the account once the session
    // resolves, and the address that was opened during the session check must
    // be applied to THAT state, not only to the one drawn before it.
  }, [route, userId]);

  // Another account's screens never carry over: a sign-out (no user) and a
  // later sign-in, or a switch between accounts, both start the panel list
  // empty (see the panel bookkeeping below).
  if (panels.current.account !== userId) {
    panels.current = { account: userId, keys: [] };
    routedScreens.current = {};
  }

  if (!userId) return <>{children}</>;

  const current = selectedTab(state) ?? findTab(state, LIBRARY_TAB_KEY);
  const currentKey = current?.key ?? LIBRARY_TAB_KEY;
  const appFor = (tab: WorkspaceTab): WorkspaceRailApp | null => {
    if (isPresetTabKey(tab.key)) return null;
    const app = apps?.get(tab.ref);
    if (!app) return null;
    return {
      label: app.display_name,
      color: app.icon_color,
      glyph: app.icon_glyph,
      imagePath: app.icon_image_path,
      listingIconUrl: app.listing_icon_url,
    };
  };

  const onFrameRefused = (instanceId: string) =>
    rememberWorkspaceEmbed(instanceId, "browser");
  // The host now admits a frame it refused before: the stored fallback is no
  // longer true, so the tab frames again and the next visit starts framed.
  const onFrameAllowed = (instanceId: string) =>
    rememberWorkspaceEmbed(instanceId, "frame");

  // The screens this document keeps: one panel per tab that has been selected
  // at least once. A tab is mounted on its first selection and then stays
  // mounted, hidden while another tab is selected, so leaving a tab never
  // reloads its App (a new iframe, a new open page), the Data Explorer or the
  // Library. Panels are appended in the order their tabs were FIRST selected,
  // never in rail order: moving a keyed sibling moves its DOM node, and moving
  // an iframe reloads it, so dragging or pinning a tab must never reorder these
  // elements. A routed tab (Library, Settings) has no body of its own; its
  // screen is the route's `children`, which exists only while the address is
  // that tab's route. The last screen seen for it is remembered and drawn while
  // the tab is not selected (the live `children` when it is current, so the
  // element is updated in place instead of remounted).
  //
  // The refs are adjusted during render, idempotently: the selected tab's panel
  // is drawn in the same render the tab becomes selected, with no empty frame.
  const routeKey = tabKeyFromRoute(route);
  if (routeKey === LIBRARY_TAB_KEY || routeKey === SETTINGS_TAB_KEY) {
    routedScreens.current[routeKey] = { route, screen: children };
  }
  const openKeys = new Set(state.tabs.map((entry) => entry.key));
  const keptPanels = panels.current.keys.filter((key) => openKeys.has(key));
  const mountedKeys =
    current && !keptPanels.includes(current.key)
      ? [...keptPanels, current.key]
      : keptPanels;
  panels.current.keys = mountedKeys;

  /** One mounted panel's body: its routed screen, or the branch this tab drew before. */
  const renderPanelBody = (tab: WorkspaceTab): ReactNode => {
    if (tab.key === LIBRARY_TAB_KEY || tab.key === SETTINGS_TAB_KEY) {
      const remembered = routedScreens.current[tab.key];
      if (!remembered) return null;
      // The route's own screen, including the actions that live on a builtin
      // tab (the Settings sub-paths, the app import page). The Library home
      // owns its padding already; the other screens keep the shell's.
      return (
        <div
          className={
            tab.key === SETTINGS_TAB_KEY || remembered.route !== "/"
              ? "workspace-pane workspace-pane--routed workspace-pane--padded"
              : "workspace-pane workspace-pane--routed"
          }
        >
          {remembered.screen}
        </div>
      );
    }
    if (tab.key === DATA_TAB_KEY) {
      return (
        <DataExplorerPane
          fetch={doFetch}
          onOpenLibrary={() => {
            selectWorkspaceTab(LIBRARY_TAB_KEY);
            if (route !== routeForTabKey(LIBRARY_TAB_KEY)) {
              onNavigate(routeForTabKey(LIBRARY_TAB_KEY));
            }
          }}
        />
      );
    }
    if (tab.key === MAIL_TAB_KEY) {
      return (
        <MailPresetPane
          state={state}
          mailInstanceId={tab.ref || presets.mail}
          apps={apps}
          loading={loading}
          isAdmin={user?.is_admin === true}
          onFrameRefused={onFrameRefused}
          onFrameAllowed={onFrameAllowed}
        />
      );
    }
    const app = apps?.get(tab.ref) ?? null;
    return loading ? (
      <LoadingPane />
    ) : app ? (
      <WorkspaceAppTab
        app={app}
        embed={embedModeOf(state, app.instance_id)}
        running={isRunning(app)}
        onFrameRefused={onFrameRefused}
        onFrameAllowed={onFrameAllowed}
      />
    ) : (
      <MissingAppPane />
    );
  };

  const selectFromChrome = (tab: WorkspaceTab) => {
    selectWorkspaceTab(tab.key);
    if (route !== routeForTabKey(tab.key)) {
      onNavigate(routeForTabKey(tab.key));
    }
  };

  const reAddPresetFromChrome = (key: PresetTabKey) => {
    reAddPresetForRoute(key);
    onNavigate(routeForTabKey(key));
  };

  return (
    <div className={mobile ? "workspace workspace--mobile" : "workspace"}>
      {mobile ? (
        <WorkspaceDock
          state={state}
          appFor={appFor}
          libraryApps={libraryApps}
          onSelect={selectFromChrome}
          onClose={(tab) => closeWorkspaceTab(tab.key)}
          onPin={(tab) => pinWorkspaceTab(tab.key)}
          onUnpin={(tab) => unpinWorkspaceTab(tab.key)}
          onMove={(tab, toIndex) => moveWorkspaceTab(tab.key, toIndex)}
          onOpenApp={(instanceId) => openAppFromLibrary(instanceId)}
          onReAddPreset={reAddPresetFromChrome}
        />
      ) : (
        <WorkspaceRail
          state={state}
          appFor={appFor}
          onSelect={selectFromChrome}
          onClose={(tab) => closeWorkspaceTab(tab.key)}
          onPin={(tab) => pinWorkspaceTab(tab.key)}
          onUnpin={(tab) => unpinWorkspaceTab(tab.key)}
          onMove={(tab, toIndex) => moveWorkspaceTab(tab.key, toIndex)}
          onToggleExpanded={() =>
            setWorkspaceRailExpanded(!state.railExpanded)
          }
          onReAddPreset={reAddPresetFromChrome}
        />
      )}
      {mountedKeys.map((key) => {
        const tab = findTab(state, key);
        if (!tab) return null;
        const routed = key === LIBRARY_TAB_KEY || key === SETTINGS_TAB_KEY;
        return (
          <div
            key={key}
            className={
              routed
                ? "workspace-content workspace-content--flows"
                : "workspace-content workspace-content--fills"
            }
            id={workspacePanelDomId(key)}
            hidden={key !== currentKey}
            // The Dock is a navigation, not a tablist, so on a phone there is no
            // tab to label a panel from: it is simply the selected screen.
            {...(mobile
              ? {}
              : {
                  role: "tabpanel" as const,
                  "aria-labelledby": workspaceTabDomId(key),
                })}
          >
            {renderPanelBody(tab)}
          </div>
        );
      })}
    </div>
  );
}
