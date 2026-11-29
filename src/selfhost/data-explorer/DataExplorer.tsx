/**
 * The Data Explorer: the workspace's 「データ」 tab, now a folder browser.
 *
 * It is the workspace's Data tab, not a screen of its own: the shell mounts it
 * only while that tab is selected, so opening the workspace asks the
 * DataResource routes for nothing until somebody opens this tab.
 *
 * A wide screen draws the folder tree on the left and the current location on
 * the right: a list of folders and Resources, with the current folder's actions
 * and, only while somebody asked for them, a Resource's properties. A phone
 * draws one column instead: the roots, then one level at a time with a back
 * button, and the row menu as a bottom sheet. Opening a Resource never draws
 * its contents here: the app that uses it opens its own workspace tab.
 *
 * Current location and the expanded tree nodes are component state, so the
 * workspace keeps the tab mounted and coming back to it keeps the place.
 */
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";
import {
  Building2,
  ChevronLeft,
  ChevronRight,
  Folder,
  FolderPlus,
  MoreHorizontal,
  User,
  Users,
} from "lucide-react";
import { t, useLocale } from "@/i18n/locale";
import {
  createExplorerFolder,
  deleteExplorerFolder,
  loadExplorerContents,
  loadExplorerFolders,
  loadExplorerRoots,
  loadResourceApps,
  putExplorerPlacement,
  putResourceDefaultApp,
  renameExplorerFolder,
  searchExplorer,
  type DataResourceSummary,
  type DataSort,
  type ExplorerAppCandidate,
  type ExplorerContents,
  type ExplorerFolder,
  type ExplorerResourceApps,
  type ExplorerRoot,
  type ExplorerSearchFolder,
  type ExplorerSearchResource,
  type ExplorerSearchResults as ExplorerSearchResultSet,
} from "./client";
import {
  DeleteFolderDialog,
  FolderNameDialog,
  MoveDialog,
} from "./FolderDialogs";
import {
  ExplorerList,
  ExplorerSearchResults,
  type MoreState,
  type RowMenuRequest,
} from "./ExplorerList";
import {
  FolderTree,
  folderExpandedKey,
  rootExpandedKey,
  type TreeRoot,
} from "./FolderTree";
import {
  explorerRefusal,
  movedResourcesNotice,
  pathLabel,
  protocolKindLabel,
  rootKindOf,
  rootLabel,
  resourceTitle,
  shortDateLabel,
} from "./labels";
import { OpenResourceDialog } from "./OpenResourceDialog";
import { PropertiesPanel } from "./PropertiesPanel";
import { RowMenu, type MenuAnchor, type RowMenuItem } from "./RowMenu";
import "./data-explorer.css";

/** How long a search keystroke waits before it becomes a request. */
export const SEARCH_DEBOUNCE_MS = 250;

/** The workspace's own breakpoint for a screen that is too narrow for panes. */
export const NARROW_QUERY = "(max-width: 900px)";

/** How long a finger rests on a row before the row's menu opens. */
export const LONG_PRESS_MS = 500;

/** How far a finger may move before a press stops being a long press. */
export const LONG_PRESS_MOVE_TOLERANCE = 8;

type ListState = "loading" | "ready" | "error";
type SearchState = "idle" | "loading" | "ready" | "error";

/** Where the Explorer is: one scope, and a folder in it (null is the root). */
type Location = {
  scope: string;
  kind: string;
  rootName: string;
  canManage: boolean;
  folderId: string | null;
  folderName: string | null;
};

/** Something the move dialog is moving. */
type MoveTarget =
  | { kind: "folder"; folder: ExplorerFolder; name: string }
  | { kind: "resource"; resource: DataResourceSummary; name: string };

type MenuState = {
  items: RowMenuItem[];
  anchor: MenuAnchor | null;
  sheet: boolean;
  trigger: HTMLElement | null;
};

type FolderNameState = {
  mode: "create" | "rename";
  /** Where a new folder goes; null is the scope's root. */
  parentId: string | null;
  /** The folder being renamed, when renaming. */
  folder: ExplorerFolder | null;
  initialName: string;
};

type ChooserState = {
  resource: DataResourceSummary;
  mode: "open" | "choose";
  state: "ready" | "error";
  apps: ExplorerResourceApps | null;
  always: boolean;
  busy: boolean;
  error: string | null;
};

function useDebouncedValue<T>(value: T, delayMs: number): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delayMs);
    return () => clearTimeout(timer);
  }, [value, delayMs]);
  return debounced;
}

/**
 * Whether a media query matches, kept current.
 *
 * jsdom, an old browser and a page rendered before hydration all have no
 * matchMedia; they get the wide layout, which is the one that degrades safely
 * because the shell's own rail is already hidden below its breakpoint.
 */
function useMediaQuery(query: string): boolean {
  const read = () => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
      return false;
    }
    try {
      return window.matchMedia(query).matches;
    } catch {
      return false;
    }
  };
  const [matches, setMatches] = useState(read);
  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
      return;
    }
    let media: MediaQueryList;
    try {
      media = window.matchMedia(query);
    } catch {
      return;
    }
    const update = () => setMatches(media.matches);
    update();
    if (typeof media.addEventListener === "function") {
      media.addEventListener("change", update);
      return () => media.removeEventListener("change", update);
    }
    const legacy = media as unknown as {
      addListener?: (listener: () => void) => void;
      removeListener?: (listener: () => void) => void;
    };
    legacy.addListener?.(update);
    return () => legacy.removeListener?.(update);
  }, [query]);
  return matches;
}

/** Whether the screen is a phone: one column instead of the tree and the list. */
export function useNarrowViewport(): boolean {
  return useMediaQuery(NARROW_QUERY);
}

function ListSkeleton() {
  return (
    <div className="data-explorer-skeleton" role="status" aria-label={t("Loading…")}>
      {[0, 1, 2, 3, 4].map((index) => (
        <div key={index} className="data-explorer-skeleton-row" />
      ))}
    </div>
  );
}

function RootIcon({ kind }: { kind: string }) {
  const resolved = rootKindOf(kind);
  if (resolved === "user") return <User aria-hidden="true" size={16} />;
  if (resolved === "shared") return <Users aria-hidden="true" size={16} />;
  return <Building2 aria-hidden="true" size={16} />;
}

/** A person's data first, then each organization, then what was shared. */
function orderRoots(roots: ExplorerRoot[]): ExplorerRoot[] {
  const rank = (kind: string) => {
    const resolved = rootKindOf(kind);
    if (resolved === "user") return 0;
    if (resolved === "organization") return 1;
    return 2;
  };
  return [...roots].sort((left, right) => rank(left.kind) - rank(right.kind));
}

export type DataExplorerProps = {
  /** Open the app's existing workspace tab; never starts or stops anything. */
  onOpenApp?: (instanceId: string) => void;
  /** Go to the Library, where a person adds an app that can open the data. */
  onOpenLibrary?: () => void;
  /** Injected in tests; the workspace passes the page's own fetch. */
  fetch?: typeof fetch;
};

/** The workspace's Data tab. */
export default function DataExplorer({
  onOpenApp,
  onOpenLibrary,
  fetch: doFetch,
}: DataExplorerProps) {
  useLocale();
  const narrow = useNarrowViewport();

  // ── The roots and the current location ────────────────────────────────
  const [roots, setRoots] = useState<ExplorerRoot[]>([]);
  const [rootsState, setRootsState] = useState<ListState>("loading");
  const [rootsToken, setRootsToken] = useState(0);
  const [current, setCurrent] = useState<Location | null>(null);
  const [stack, setStack] = useState<Location[]>([]);

  // ── The tree ──────────────────────────────────────────────────────────
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [foldersByScope, setFoldersByScope] = useState<
    Record<string, ExplorerFolder[]>
  >({});
  const [loadingScopes, setLoadingScopes] = useState<Record<string, boolean>>(
    {},
  );
  const foldersRef = useRef<Record<string, ExplorerFolder[]>>({});
  const folderRequests = useRef(new Map<string, Promise<void>>());

  // ── The current location's contents ───────────────────────────────────
  const [contents, setContents] = useState<ExplorerContents | null>(null);
  const [contentsState, setContentsState] = useState<ListState>("loading");
  const [moreState, setMoreState] = useState<MoreState>("idle");
  const [sort, setSort] = useState<DataSort>("updated_desc");
  const [reloadToken, setReloadToken] = useState(0);

  // ── Search ────────────────────────────────────────────────────────────
  const [search, setSearch] = useState("");
  const debouncedSearch = useDebouncedValue(search, SEARCH_DEBOUNCE_MS);
  const [searchResults, setSearchResults] =
    useState<ExplorerSearchResultSet | null>(null);
  const [searchState, setSearchState] = useState<SearchState>("idle");
  const [searchToken, setSearchToken] = useState(0);

  // ── Properties, menus and dialogs ─────────────────────────────────────
  const [properties, setProperties] = useState<DataResourceSummary | null>(null);
  const [menu, setMenu] = useState<MenuState | null>(null);
  const [folderNameDialog, setFolderNameDialog] =
    useState<FolderNameState | null>(null);
  const [folderNameBusy, setFolderNameBusy] = useState(false);
  const [folderNameError, setFolderNameError] = useState<string | null>(null);
  const [moveDialog, setMoveDialog] = useState<{
    target: MoveTarget;
    scope: string;
  } | null>(null);
  const [moveBusy, setMoveBusy] = useState(false);
  const [moveError, setMoveError] = useState<string | null>(null);
  const [deleteDialog, setDeleteDialog] = useState<{
    folder: ExplorerFolder;
    parentName: string;
  } | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [chooser, setChooser] = useState<ChooserState | null>(null);

  // ── Feedback ──────────────────────────────────────────────────────────
  const [notice, setNotice] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  /** The long press in flight, so leaving or scrolling cancels it. */
  const press = useRef<{
    timer: ReturnType<typeof setTimeout>;
    x: number;
    y: number;
  } | null>(null);
  const suppressClick = useRef(false);

  /** The scroll listener that cancels a long press; present only while pressed. */
  const pressScroll = useRef<(() => void) | null>(null);

  const cancelPress = useCallback(() => {
    if (pressScroll.current) {
      window.removeEventListener("scroll", pressScroll.current, true);
      pressScroll.current = null;
    }
    if (!press.current) return;
    clearTimeout(press.current.timer);
    press.current = null;
  }, []);

  useEffect(() => cancelPress, [cancelPress]);

  const reload = useCallback(() => setReloadToken((value) => value + 1), []);

  // ── Roots ─────────────────────────────────────────────────────────────
  useEffect(() => {
    const controller = new AbortController();
    let live = true;
    setRootsState("loading");
    void loadExplorerRoots({ fetch: doFetch, signal: controller.signal })
      .then((list) => {
        if (!live) return;
        const ordered = orderRoots(list);
        setRoots(ordered);
        setRootsState("ready");
        setCurrent((previous) => {
          if (previous) {
            const kept = ordered.find((root) => root.scope === previous.scope);
            if (kept) return previous;
          }
          return ordered.length > 0 ? locationOf(keptRoot(ordered, null)) : null;
        });
      })
      .catch(() => {
        if (live) setRootsState("error");
      });
    return () => {
      live = false;
      controller.abort();
    };
  }, [doFetch, rootsToken]);

  // ── The tree's folders, one request per scope ─────────────────────────
  const ensureFolders = useCallback(
    (scope: string, force = false): Promise<void> => {
      if (!force && foldersRef.current[scope]) return Promise.resolve();
      const existing = folderRequests.current.get(scope);
      if (existing) return existing;
      setLoadingScopes((state) => ({ ...state, [scope]: true }));
      const request = loadExplorerFolders(scope, { fetch: doFetch })
        .then((page) => {
          foldersRef.current[scope] = page.folders;
          setFoldersByScope((state) => ({ ...state, [scope]: page.folders }));
        })
        .catch(() => {
          // The tree simply stays empty; the contents list reports its own error.
        })
        .finally(() => {
          folderRequests.current.delete(scope);
          setLoadingScopes((state) => {
            const next = { ...state };
            delete next[scope];
            return next;
          });
        });
      folderRequests.current.set(scope, request);
      return request;
    },
    [doFetch],
  );

  const refreshFolders = useCallback(
    (scope: string) => {
      folderRequests.current.delete(scope);
      void ensureFolders(scope, true);
    },
    [ensureFolders],
  );

  /** Open the tree down to a location, so the current folder is visible. */
  const expandTo = useCallback((scope: string, folderId: string | null) => {
    setExpanded((state) => {
      const next = { ...state, [rootExpandedKey(scope)]: true };
      if (folderId) {
        const folders = foldersRef.current[scope] ?? [];
        let parent =
          folders.find((folder) => folder.folder_id === folderId)?.parent_id ??
          null;
        while (parent) {
          next[folderExpandedKey(scope, parent)] = true;
          parent =
            folders.find((folder) => folder.folder_id === parent)?.parent_id ??
            null;
        }
      }
      return next;
    });
  }, []);

  useEffect(() => {
    if (!current) return;
    void ensureFolders(current.scope).then(() =>
      expandTo(current.scope, current.folderId),
    );
  }, [current, ensureFolders, expandTo]);

  // ── The current location's contents ───────────────────────────────────
  const scope = current?.scope ?? null;
  const folderId = current?.folderId ?? null;

  useEffect(() => {
    if (!scope) return;
    const controller = new AbortController();
    let live = true;
    setContentsState("loading");
    setContents(null);
    setMoreState("idle");
    void loadExplorerContents(
      { scope, folder: folderId, sort },
      { fetch: doFetch, signal: controller.signal },
    )
      .then((next) => {
        if (!live) return;
        if (!next) {
          setContentsState("error");
          return;
        }
        setContents(next);
        setContentsState("ready");
        setCurrent((place) =>
          place &&
          place.scope === next.scope &&
          (place.folderId ?? null) === (next.folder ?? null)
            ? {
                ...place,
                canManage: next.can_manage,
                folderName: next.folder
                  ? place.folderName ??
                    next.path[next.path.length - 1]?.name ??
                    null
                  : null,
              }
            : place,
        );
      })
      .catch(() => {
        if (live) setContentsState("error");
      });
    return () => {
      live = false;
      controller.abort();
    };
  }, [doFetch, folderId, reloadToken, scope, sort]);

  // ── Search ────────────────────────────────────────────────────────────
  const query = debouncedSearch.trim();
  useEffect(() => {
    if (!query) {
      setSearchResults(null);
      setSearchState("idle");
      return;
    }
    const controller = new AbortController();
    let live = true;
    setSearchState("loading");
    void searchExplorer(query, { fetch: doFetch, signal: controller.signal })
      .then((results) => {
        if (!live) return;
        setSearchResults(results);
        setSearchState("ready");
      })
      .catch(() => {
        if (live) {
          setSearchResults(null);
          setSearchState("error");
        }
      });
    return () => {
      live = false;
      controller.abort();
    };
  }, [doFetch, query, searchToken]);

  // ── Derived state ─────────────────────────────────────────────────────
  const rootsList = useMemo<TreeRoot[]>(
    () =>
      roots.map((root) => ({
        scope: root.scope,
        kind: root.kind,
        name: root.name,
        canManage: root.can_manage,
      })),
    [roots],
  );
  const rootForScope = useMemo(() => {
    const byScope = new Map<string, ExplorerRoot>();
    for (const root of roots) byScope.set(root.scope, root);
    return byScope;
  }, [roots]);

  const path =
    contents &&
    contents.scope === scope &&
    (contents.folder ?? null) === folderId
      ? contents.path
      : [];
  const rootName = current?.rootName ?? "";
  const currentName = folderId
    ? current?.folderName ?? path[path.length - 1]?.name ?? ""
    : rootName;
  const canManage = contents?.can_manage ?? current?.canManage ?? false;
  const searchActive = search.trim() !== "";
  const currentFolder = folderId
    ? (foldersByScope[scope ?? ""] ?? []).find(
        (folder) => folder.folder_id === folderId,
      ) ?? null
    : null;

  // ── Navigation ────────────────────────────────────────────────────────
  const locationFor = useCallback(
    (
      root: ExplorerRoot,
      targetFolderId: string | null,
      folderName: string | null,
    ): Location => ({
      scope: root.scope,
      kind: root.kind,
      rootName: rootLabel(root),
      canManage: root.can_manage,
      folderId: targetFolderId,
      folderName,
    }),
    [],
  );

  const goTo = useCallback(
    (
      root: ExplorerRoot,
      targetFolderId: string | null,
      folderName: string | null,
      push = false,
    ) => {
      const location = locationFor(root, targetFolderId, folderName);
      setCurrent(location);
      setProperties(null);
      setMenu(null);
      setNotice(null);
      setActionError(null);
      setSearch("");
      if (push) setStack((previous) => [...previous, location]);
      void ensureFolders(root.scope);
    },
    [ensureFolders, locationFor],
  );

  const treeNavigate = useCallback(
    (targetScope: string, targetFolderId: string | null) => {
      const root = rootForScope.get(targetScope);
      if (!root) return;
      const folderName = targetFolderId
        ? locationsFolderName(targetScope, targetFolderId)
        : null;
      goTo(root, targetFolderId, folderName);
    },
    [goTo, rootForScope],
  );

  const locationsFolderName = (
    targetScope: string,
    targetFolderId: string,
  ): string | null =>
    (foldersByScope[targetScope] ?? []).find(
      (folder) => folder.folder_id === targetFolderId,
    )?.name ?? null;

  const goHome = () => {
    const root = roots.find((entry) => rootKindOf(entry.kind) === "user") ?? roots[0];
    if (root) goTo(root, null, null);
  };

  const phoneBack = () => {
    if (stack.length === 0) return;
    const next = stack.slice(0, -1);
    setStack(next);
    setProperties(null);
    if (next.length > 0) {
      setCurrent(next[next.length - 1] ?? null);
    } else {
      const home =
        roots.find((entry) => rootKindOf(entry.kind) === "user") ?? roots[0];
      if (home) setCurrent(locationFor(home, null, null));
    }
  };

  const phoneToCrumbs = (index: number) => {
    const next = stack.slice(0, index + 2);
    setStack(next);
    setProperties(null);
    setCurrent(next[next.length - 1] ?? null);
  };

  const loadMore = useCallback(async () => {
    if (!scope || !contents?.next_cursor || moreState === "loading") return;
    const page = contents;
    setMoreState("loading");
    try {
      const next = await loadExplorerContents(
        { scope, folder: folderId, after: page.next_cursor, sort },
        { fetch: doFetch },
      );
      if (!next) {
        setMoreState("error");
        return;
      }
      setContents((previous) => {
        if (previous !== page) return previous;
        const seen = new Set(
          previous.resources.map((resource) => resource.resource_id),
        );
        return {
          ...previous,
          resources: [
            ...previous.resources,
            ...next.resources.filter(
              (resource) => !seen.has(resource.resource_id),
            ),
          ],
          next_cursor: next.next_cursor,
        };
      });
      setMoreState("idle");
    } catch {
      setMoreState("error");
    }
  }, [contents, doFetch, folderId, moreState, scope, sort]);

  // ── Opening a Resource ────────────────────────────────────────────────
  const openResource = useCallback(
    async (resource: DataResourceSummary, choose: boolean) => {
      setActionError(null);
      try {
        const apps = await loadResourceApps(resource.resource_id, {
          fetch: doFetch,
        });
        // A default app opens its existing workspace tab at once: the chooser
        // is for when there is no answer yet, or when somebody asked for it.
        if (!choose && apps?.default_instance_id) {
          onOpenApp?.(apps.default_instance_id);
          return;
        }
        setChooser({
          resource,
          mode: choose ? "choose" : "open",
          state: "ready",
          apps: apps ?? { default_instance_id: null, candidates: [] },
          always: false,
          busy: false,
          error: null,
        });
      } catch {
        setChooser({
          resource,
          mode: choose ? "choose" : "open",
          state: "error",
          apps: null,
          always: false,
          busy: false,
          error: t("Could not open this data."),
        });
      }
    },
    [doFetch, onOpenApp],
  );

  const openCandidate = async (candidate: ExplorerAppCandidate) => {
    if (!chooser) return;
    const target = candidate.instance_id;
    if (chooser.always) {
      setChooser((state) => (state ? { ...state, busy: true, error: null } : state));
      try {
        await putResourceDefaultApp(chooser.resource.resource_id, target, {
          fetch: doFetch,
        });
      } catch (cause) {
        setChooser((state) =>
          state
            ? { ...state, busy: false, error: explorerRefusal(cause, "data") }
            : state,
        );
        return;
      }
    }
    setChooser(null);
    onOpenApp?.(target);
  };

  const clearDefaultApp = async () => {
    if (!chooser) return;
    setChooser((state) => (state ? { ...state, busy: true, error: null } : state));
    try {
      await putResourceDefaultApp(chooser.resource.resource_id, null, {
        fetch: doFetch,
      });
      setChooser((state) =>
        state && state.apps
          ? {
              ...state,
              busy: false,
              apps: { ...state.apps, default_instance_id: null },
            }
          : state,
      );
    } catch (cause) {
      setChooser((state) =>
        state
          ? { ...state, busy: false, error: explorerRefusal(cause, "data") }
          : state,
      );
    }
  };

  // ── Folder actions ────────────────────────────────────────────────────
  const submitFolderName = async (name: string) => {
    if (!folderNameDialog || !scope) return;
    setFolderNameBusy(true);
    setFolderNameError(null);
    try {
      if (folderNameDialog.mode === "create") {
        await createExplorerFolder(
          { scope, parent_id: folderNameDialog.parentId, name },
          { fetch: doFetch },
        );
      } else if (folderNameDialog.folder) {
        await renameExplorerFolder(
          folderNameDialog.folder.folder_id,
          { name },
          { fetch: doFetch },
        );
        if (folderId === folderNameDialog.folder.folder_id) {
          setCurrent((place) =>
            place ? { ...place, folderName: name } : place,
          );
        }
      }
      setFolderNameDialog(null);
      refreshFolders(scope);
      reload();
    } catch (cause) {
      setFolderNameError(explorerRefusal(cause));
    } finally {
      setFolderNameBusy(false);
    }
  };

  const openDeleteDialog = (folder: ExplorerFolder, parentName: string) => {
    setDeleteError(null);
    setDeleteDialog({ folder, parentName });
  };

  const confirmDeleteFolder = async () => {
    if (!deleteDialog || !scope) return;
    const { folder, parentName } = deleteDialog;
    setDeleteBusy(true);
    setDeleteError(null);
    try {
      const result = await deleteExplorerFolder(folder.folder_id, {
        fetch: doFetch,
      });
      setDeleteDialog(null);
      const deletingCurrent = folderId === folder.folder_id;
      const root = rootForScope.get(scope);
      if (deletingCurrent && root) {
        const parentFolderId = folder.parent_id ?? null;
        const parentFolder = parentFolderId
          ? (foldersByScope[scope] ?? []).find(
              (entry) => entry.folder_id === parentFolderId,
            ) ?? null
          : null;
        goTo(
          root,
          parentFolderId,
          parentFolder?.name ??
            (parentFolderId ? path[path.length - 2]?.name ?? null : null),
        );
      }
      refreshFolders(scope);
      reload();
      if (result.moved_resources > 0) {
        setNotice(
          movedResourcesNotice(result.moved_resources, parentName),
        );
      }
    } catch (cause) {
      setDeleteError(explorerRefusal(cause));
    } finally {
      setDeleteBusy(false);
    }
  };

  const confirmMove = async (destination: string | null) => {
    if (!moveDialog) return;
    const { target, scope: targetScope } = moveDialog;
    setMoveBusy(true);
    setMoveError(null);
    try {
      if (target.kind === "folder") {
        await renameExplorerFolder(
          target.folder.folder_id,
          { parent_id: destination },
          { fetch: doFetch },
        );
      } else {
        await putExplorerPlacement(target.resource.resource_id, destination, {
          fetch: doFetch,
        });
      }
      setMoveDialog(null);
      refreshFolders(targetScope);
      reload();
    } catch (cause) {
      setMoveError(
        explorerRefusal(cause, target.kind === "resource" ? "data" : "folder"),
      );
    } finally {
      setMoveBusy(false);
    }
  };

  // ── Menus ─────────────────────────────────────────────────────────────
  const openMenu = (
    items: RowMenuItem[],
    trigger: HTMLElement,
    point?: MenuAnchor,
  ) => {
    const rect = trigger.getBoundingClientRect();
    setMenu({
      items,
      anchor: point ?? { x: rect.left, y: rect.bottom + 4 },
      sheet: narrow,
      trigger,
    });
  };

  const folderMenuItems = (folder: ExplorerFolder, parentName: string) => {
    const items: RowMenuItem[] = [
      {
        label: t("Open"),
        onSelect: () => {
          const root = rootForScope.get(scope ?? "");
          if (root && narrow) goTo(root, folder.folder_id, folder.name, true);
          else if (root) goTo(root, folder.folder_id, folder.name);
        },
      },
    ];
    if (canManage) {
      items.push(
        {
          label: t("Rename"),
          onSelect: () =>
            setFolderNameDialog({
              mode: "rename",
              parentId: null,
              folder,
              initialName: folder.name,
            }),
        },
        {
          label: t("Move"),
          onSelect: () =>
            setMoveDialog({
              target: { kind: "folder", folder, name: folder.name },
              scope: scope ?? "",
            }),
        },
        {
          label: t("Delete"),
          danger: true,
          onSelect: () => openDeleteDialog(folder, parentName),
        },
      );
    }
    return items;
  };

  const resourceMenuItems = (resource: DataResourceSummary) => {
    const items: RowMenuItem[] = [
      { label: t("Open"), onSelect: () => void openResource(resource, false) },
      {
        label: t("Open in another app"),
        onSelect: () => void openResource(resource, true),
      },
    ];
    if (canManage) {
      items.push({
        label: t("Move"),
        onSelect: () =>
          setMoveDialog({
            target: {
              kind: "resource",
              resource,
              name: resourceTitle(resource),
            },
            scope: scope ?? "",
          }),
      });
    }
    items.push({
      label: t("Properties"),
      onSelect: () => setProperties(resource),
    });
    return items;
  };

  const rowMenu = (request: RowMenuRequest) => {
    if (request.row.kind === "folder") {
      openMenu(
        folderMenuItems(request.row.folder, currentName),
        request.trigger,
        request.point,
      );
    } else {
      openMenu(
        resourceMenuItems(request.row.resource),
        request.trigger,
        request.point,
      );
    }
  };

  // ── Long press (phone) ────────────────────────────────────────────────
  const beginPress = (
    event: ReactPointerEvent,
    onLongPress: () => void,
  ) => {
    cancelPress();
    suppressClick.current = false;
    const { clientX: x, clientY: y } = event;
    const timer = setTimeout(() => {
      cancelPress();
      suppressClick.current = true;
      onLongPress();
    }, LONG_PRESS_MS);
    press.current = { timer, x, y };
    // A scroll moves the row under the finger, so the press it started is over.
    const onScroll = () => cancelPress();
    pressScroll.current = onScroll;
    window.addEventListener("scroll", onScroll, true);
  };

  const movePress = (event: ReactPointerEvent) => {
    const active = press.current;
    if (!active) return;
    const distance = Math.hypot(event.clientX - active.x, event.clientY - active.y);
    if (distance > LONG_PRESS_MOVE_TOLERANCE) cancelPress();
  };

  const endPress = () => cancelPress();

  // ── Renamed and deleted Resources ─────────────────────────────────────
  const resourceRenamed = (resourceId: string, displayName: string) => {
    setContents((state) =>
      state
        ? {
            ...state,
            resources: state.resources.map((resource) =>
              resource.resource_id === resourceId
                ? { ...resource, display_name: displayName }
                : resource,
            ),
          }
        : state,
    );
    setProperties((state) =>
      state && state.resource_id === resourceId
        ? { ...state, display_name: displayName }
        : state,
    );
  };

  const resourceDeleted = () => {
    setProperties(null);
    reload();
  };

  const openSearchFolder = (folder: ExplorerSearchFolder) => {
    const root = rootForScope.get(folder.scope);
    if (!root) return;
    goTo(root, folder.folder_id, folder.name, narrow);
  };

  const openSearchResource = (entry: ExplorerSearchResource) => {
    void openResource(entry.resource, false);
  };

  // ── Fragments shared by both layouts ──────────────────────────────────
  const searchBox = (
    <input
      className="data-explorer-search"
      type="search"
      value={search}
      placeholder={t("Search data")}
      aria-label={t("Search data")}
      onChange={(event) => setSearch(event.target.value)}
    />
  );

  const feedback = (
    <>
      {notice ? (
        <p className="data-explorer-notice" role="status">
          {notice}
        </p>
      ) : null}
      {actionError ? (
        <p className="data-explorer-error" role="alert">
          {actionError}
        </p>
      ) : null}
    </>
  );

  const searchSection = searchActive ? (
    <section className="data-explorer-results" aria-label={t("Search results")}>
      {searchState === "loading" ? <ListSkeleton /> : null}
      {searchState === "error" ? (
        <div className="data-explorer-state" role="alert">
          <p>{t("Could not search data.")}</p>
          <button
            type="button"
            className="data-explorer-action"
            onClick={() => setSearchToken((value) => value + 1)}
          >
            {t("Retry")}
          </button>
        </div>
      ) : null}
      {searchState === "ready" &&
      searchResults &&
      searchResults.folders.length === 0 &&
      searchResults.resources.length === 0 ? (
        <p className="data-explorer-state" role="status">
          {t("No data matches your search.")}
        </p>
      ) : null}
      {searchState === "ready" && searchResults ? (
        <ExplorerSearchResults
          folders={searchResults.folders}
          resources={searchResults.resources}
          rootNameFor={(targetScope) => {
            const root = rootForScope.get(targetScope);
            return root ? rootLabel(root) : "";
          }}
          onOpenFolder={openSearchFolder}
          onOpenResource={openSearchResource}
        />
      ) : null}
    </section>
  ) : null;

  const contentsSection = (
    <section className="data-explorer-results" aria-label={t("Folder contents")}>
      {contentsState === "loading" ? <ListSkeleton /> : null}
      {contentsState === "error" ? (
        <div className="data-explorer-state" role="alert">
          <p>{t("Could not load this folder.")}</p>
          <button type="button" className="data-explorer-action" onClick={reload}>
            {t("Retry")}
          </button>
        </div>
      ) : null}
      {contentsState === "ready" &&
      contents &&
      contents.folders.length === 0 &&
      contents.resources.length === 0 ? (
        <p className="data-explorer-state" role="status">
          {t("This folder is empty")}
        </p>
      ) : null}
      {contentsState === "ready" &&
      contents &&
      (contents.folders.length > 0 || contents.resources.length > 0) ? (
        <ExplorerList
          folders={contents.folders}
          resources={contents.resources}
          sort={sort}
          onSortChange={setSort}
          nextCursor={contents.next_cursor}
          moreState={moreState}
          onLoadMore={() => void loadMore()}
          onOpenFolder={(folder) => {
            const root = rootForScope.get(scope ?? "");
            if (!root) return;
            goTo(root, folder.folder_id, folder.name, narrow);
          }}
          onOpenResource={(resource) => void openResource(resource, false)}
          onRowMenu={rowMenu}
        />
      ) : null}
    </section>
  );

  const locationBlock = (
    <div className="data-explorer-location">
      <div className="data-explorer-location-heading">
        <Folder aria-hidden="true" size={18} />
        <h2 className="data-explorer-location-title">{currentName}</h2>
      </div>
      {canManage ? (
        <div className="data-explorer-location-actions">
          <button
            type="button"
            className="data-explorer-action"
            onClick={() =>
              setFolderNameDialog({
                mode: "create",
                parentId: folderId,
                folder: null,
                initialName: "",
              })
            }
          >
            <FolderPlus aria-hidden="true" size={16} />
            {t("New folder")}
          </button>
          {currentFolder ? (
            <button
              type="button"
              className="data-explorer-icon-button"
              aria-label={t("More actions")}
              aria-haspopup="menu"
              onClick={(event) =>
                openMenu(
                  folderMenuItems(
                    currentFolder,
                    path.length > 1
                      ? path[path.length - 2].name
                      : rootName,
                  ),
                  event.currentTarget,
                )
              }
            >
              <MoreHorizontal aria-hidden="true" size={18} />
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );

  // ── Desktop ───────────────────────────────────────────────────────────
  const desktop = (
    <>
      <header className="data-explorer-topbar">
        <nav className="data-explorer-breadcrumb" aria-label={t("Breadcrumb")}>
          <h1 className="data-explorer-breadcrumb-home">
            <button type="button" className="data-explorer-crumb" onClick={goHome}>
              {t("Data")}
            </button>
          </h1>
          {current ? (
            <>
              <span className="data-explorer-crumb-sep" aria-hidden="true">
                ›
              </span>
              <button
                type="button"
                className="data-explorer-crumb"
                onClick={() => {
                  const root = rootForScope.get(current.scope);
                  if (root) goTo(root, null, null);
                }}
              >
                {current.rootName}
              </button>
            </>
          ) : null}
          {path.map((entry, index) => (
            <span className="data-explorer-crumb-group" key={entry.folder_id}>
              <span className="data-explorer-crumb-sep" aria-hidden="true">
                ›
              </span>
              <button
                type="button"
                className="data-explorer-crumb"
                title={pathLabel(path.slice(0, index + 1))}
                onClick={() => {
                  const root = rootForScope.get(scope ?? "");
                  if (!root) return;
                  goTo(root, entry.folder_id, entry.name);
                }}
              >
                {entry.name}
              </button>
            </span>
          ))}
        </nav>
        {searchBox}
      </header>
      <div className="data-explorer-body">
        <FolderTree
          roots={rootsList}
          expanded={expanded}
          foldersByScope={foldersByScope}
          loadingScopes={loadingScopes}
          current={
            current
              ? { scope: current.scope, folderId: current.folderId }
              : null
          }
          onToggleRoot={(root) => {
            const key = rootExpandedKey(root.scope);
            setExpanded((state) => ({ ...state, [key]: !state[key] }));
            void ensureFolders(root.scope);
          }}
          onToggleFolder={(targetScope, targetFolderId) => {
            const key = folderExpandedKey(targetScope, targetFolderId);
            setExpanded((state) => ({ ...state, [key]: !state[key] }));
          }}
          onNavigate={treeNavigate}
        />
        <div className="data-explorer-main">
          {locationBlock}
          {feedback}
          {searchSection}
          {searchActive ? null : contentsSection}
        </div>
        {properties ? (
          <PropertiesPanel
            resource={properties}
            fetch={doFetch}
            onOpenApp={onOpenApp}
            onRenamed={resourceRenamed}
            onDeleted={resourceDeleted}
            onClose={() => setProperties(null)}
          />
        ) : null}
      </div>
    </>
  );

  // ── Phone ─────────────────────────────────────────────────────────────
  const phoneRoots =
    rootsState === "loading" ? (
      <ListSkeleton />
    ) : rootsState === "error" ? (
      <div className="data-explorer-state" role="alert">
        <p>{t("Could not load your data.")}</p>
        <button
          type="button"
          className="data-explorer-action"
          onClick={() => setRootsToken((value) => value + 1)}
        >
          {t("Retry")}
        </button>
      </div>
    ) : (
      <ul className="data-explorer-root-rows">
        {rootsList.map((root) => (
          <li key={root.scope}>
            <button
              type="button"
              className="data-explorer-root-row"
              onClick={() => {
                const entry = rootForScope.get(root.scope);
                if (entry) goTo(entry, null, null, true);
              }}
            >
              <RootIcon kind={root.kind} />
              <span className="data-explorer-root-name">{rootLabel(root)}</span>
              <ChevronRight aria-hidden="true" size={16} />
            </button>
          </li>
        ))}
      </ul>
    );

  const phoneRows = contents ? (
    <ul className="data-explorer-phone-rows">
      {contents.folders.map((folder) => (
        <li key={"folder:" + folder.folder_id}>
          <button
            type="button"
            className="data-explorer-row"
            onPointerDown={(event) => {
              // The synthetic event's currentTarget is gone by the time the
              // long press fires, so the trigger is captured now.
              const trigger = event.currentTarget;
              beginPress(event, () =>
                openMenu(folderMenuItems(folder, currentName), trigger),
              );
            }}
            onPointerMove={movePress}
            onPointerUp={endPress}
            onPointerCancel={endPress}
            onPointerLeave={endPress}
            // The long press is this row's menu, not the browser's own.
            onContextMenu={(event) => event.preventDefault()}
            onClick={() => {
              if (suppressClick.current) {
                suppressClick.current = false;
                return;
              }
              const root = rootForScope.get(scope ?? "");
              if (root) goTo(root, folder.folder_id, folder.name, true);
            }}
          >
            <span className="data-explorer-row-main">
              <span className="data-explorer-row-name">{folder.name}</span>
              <span className="data-explorer-row-meta">
                {t("Folder")} · {shortDateLabel(folder.updated_at) ?? "—"}
              </span>
            </span>
            <ChevronRight aria-hidden="true" size={16} />
          </button>
        </li>
      ))}
      {contents.resources.map((resource) => (
        <li key={"resource:" + resource.resource_id}>
          <button
            type="button"
            className="data-explorer-row"
            onPointerDown={(event) => {
              const trigger = event.currentTarget;
              beginPress(event, () =>
                openMenu(resourceMenuItems(resource), trigger),
              );
            }}
            onPointerMove={movePress}
            onPointerUp={endPress}
            onPointerCancel={endPress}
            onPointerLeave={endPress}
            // The long press is this row's menu, not the browser's own.
            onContextMenu={(event) => event.preventDefault()}
            onClick={() => {
              if (suppressClick.current) {
                suppressClick.current = false;
                return;
              }
              void openResource(resource, false);
            }}
          >
            <span className="data-explorer-row-main">
              <span className="data-explorer-row-name">
                {resourceTitle(resource)}
              </span>
              <span className="data-explorer-row-meta">
                {protocolKindLabel(resource.protocol_ref)} ·{" "}
                {shortDateLabel(resource.updated_at) ?? "—"}
              </span>
            </span>
            <ChevronRight aria-hidden="true" size={16} />
          </button>
        </li>
      ))}
    </ul>
  ) : null;

  const phoneLevel =
    stack.length > 0 ? (
      <div className="data-explorer-phone-level">
        <header className="data-explorer-phone-header">
          <button
            type="button"
            className="data-explorer-phone-back"
            aria-label={t("Back")}
            onClick={phoneBack}
          >
            <ChevronLeft aria-hidden="true" size={20} />
          </button>
          <h1 className="data-explorer-phone-title">{currentName}</h1>
          {canManage ? (
            <button
              type="button"
              className="data-explorer-phone-new"
              aria-label={t("New folder")}
              onClick={() =>
                setFolderNameDialog({
                  mode: "create",
                  parentId: folderId,
                  folder: null,
                  initialName: "",
                })
              }
            >
              <FolderPlus aria-hidden="true" size={18} />
            </button>
          ) : null}
        </header>
        <nav className="data-explorer-phone-crumbs" aria-label={t("Breadcrumb")}>
          <button
            type="button"
            className="data-explorer-crumb"
            onClick={() => {
              setStack([]);
              setProperties(null);
              const home =
                roots.find((entry) => rootKindOf(entry.kind) === "user") ??
                roots[0];
              if (home) setCurrent(locationFor(home, null, null));
            }}
          >
            {t("Data")}
          </button>
          {current ? (
            <>
              <span className="data-explorer-crumb-sep" aria-hidden="true">
                ›
              </span>
              <button
                type="button"
                className="data-explorer-crumb"
                onClick={() => phoneToCrumbs(-1)}
              >
                {current.rootName}
              </button>
            </>
          ) : null}
          {path.map((entry, index) => (
            <span className="data-explorer-crumb-group" key={entry.folder_id}>
              <span className="data-explorer-crumb-sep" aria-hidden="true">
                ›
              </span>
              <button
                type="button"
                className="data-explorer-crumb"
                onClick={() => phoneToCrumbs(index)}
              >
                {entry.name}
              </button>
            </span>
          ))}
        </nav>
        <div className="data-explorer-phone-search">{searchBox}</div>
        {feedback}
        {searchSection ?? (
          <section className="data-explorer-results" aria-label={t("Folder contents")}>
            {contentsState === "loading" ? <ListSkeleton /> : null}
            {contentsState === "error" ? (
              <div className="data-explorer-state" role="alert">
                <p>{t("Could not load this folder.")}</p>
                <button
                  type="button"
                  className="data-explorer-action"
                  onClick={reload}
                >
                  {t("Retry")}
                </button>
              </div>
            ) : null}
            {contentsState === "ready" &&
            contents &&
            contents.folders.length === 0 &&
            contents.resources.length === 0 ? (
              <p className="data-explorer-state" role="status">
                {t("This folder is empty")}
              </p>
            ) : null}
            {contentsState === "ready" ? phoneRows : null}
            {contents?.next_cursor ? (
              <div className="data-explorer-more">
                {moreState === "error" ? (
                  <p className="data-explorer-error" role="alert">
                    {t("Could not load more data.")}
                  </p>
                ) : null}
                <button
                  type="button"
                  className="data-explorer-action"
                  disabled={moreState === "loading"}
                  onClick={() => void loadMore()}
                >
                  {moreState === "loading" ? t("Loading…") : t("Load more")}
                </button>
              </div>
            ) : null}
          </section>
        )}
      </div>
    ) : null;

  const phone =
    properties !== null ? (
      <PropertiesPanel
        resource={properties}
        narrow
        fetch={doFetch}
        onOpenApp={onOpenApp}
        onRenamed={resourceRenamed}
        onDeleted={resourceDeleted}
        onClose={() => setProperties(null)}
      />
    ) : (
      <div className="data-explorer-phone">
        {stack.length === 0 ? (
          <>
            <h1 className="data-explorer-phone-title">{t("Data")}</h1>
            <div className="data-explorer-phone-search">{searchBox}</div>
            {feedback}
            {searchSection ?? phoneRoots}
          </>
        ) : (
          phoneLevel
        )}
      </div>
    );

  // ── The move dialog's destination tree ────────────────────────────────
  const moveFolders = moveDialog
    ? foldersByScope[moveDialog.scope] ?? []
    : [];
  const moveDisabledIds = useMemo(() => {
    const disabled = new Set<string>();
    if (!moveDialog || moveDialog.target.kind !== "folder") return disabled;
    const folders = foldersByScope[moveDialog.scope] ?? [];
    disabled.add(moveDialog.target.folder.folder_id);
    let grew = true;
    while (grew) {
      grew = false;
      for (const folder of folders) {
        if (
          folder.parent_id &&
          disabled.has(folder.parent_id) &&
          !disabled.has(folder.folder_id)
        ) {
          disabled.add(folder.folder_id);
          grew = true;
        }
      }
    }
    return disabled;
  }, [foldersByScope, moveDialog]);

  const moveRootName = moveDialog
    ? (() => {
        const root = rootForScope.get(moveDialog.scope);
        return root ? rootLabel(root) : rootName;
      })()
    : "";

  return (
    <section className="data-explorer" aria-label={t("Data")}>
      {narrow ? phone : desktop}

      {menu ? (
        <RowMenu
          items={menu.items}
          anchor={menu.anchor}
          sheet={menu.sheet}
          onClose={() => setMenu(null)}
          returnFocus={menu.trigger}
        />
      ) : null}

      {folderNameDialog ? (
        <FolderNameDialog
          mode={folderNameDialog.mode}
          initialName={folderNameDialog.initialName}
          busy={folderNameBusy}
          error={folderNameError}
          onCancel={() => {
            setFolderNameDialog(null);
            setFolderNameError(null);
          }}
          onSubmit={(name) => void submitFolderName(name)}
        />
      ) : null}

      {moveDialog ? (
        <MoveDialog
          targetName={moveDialog.target.name}
          rootName={moveRootName}
          folders={moveFolders}
          disabledIds={moveDisabledIds}
          busy={moveBusy}
          error={moveError}
          onCancel={() => {
            setMoveDialog(null);
            setMoveError(null);
          }}
          onConfirm={(destination) => void confirmMove(destination)}
        />
      ) : null}

      {deleteDialog ? (
        <DeleteFolderDialog
          folderName={deleteDialog.folder.name}
          parentName={deleteDialog.parentName}
          busy={deleteBusy}
          error={deleteError}
          onCancel={() => {
            setDeleteDialog(null);
            setDeleteError(null);
          }}
          onConfirm={() => void confirmDeleteFolder()}
        />
      ) : null}

      {chooser ? (
        <OpenResourceDialog
          title={resourceTitle(chooser.resource)}
          apps={chooser.apps}
          state={chooser.state === "error" ? "error" : "ready"}
          mode={chooser.mode}
          always={chooser.always}
          busy={chooser.busy}
          error={chooser.error}
          onAlwaysChange={(value) =>
            setChooser((state) => (state ? { ...state, always: value } : state))
          }
          onOpenCandidate={(candidate) => void openCandidate(candidate)}
          onClearDefault={() => void clearDefaultApp()}
          onOpenLibrary={() => {
            setChooser(null);
            onOpenLibrary?.();
          }}
          onClose={() => setChooser(null)}
        />
      ) : null}
    </section>
  );
}

/** The location a scope's root opens at. */
function locationOf(root: ExplorerRoot): Location {
  return {
    scope: root.scope,
    kind: root.kind,
    rootName: rootLabel(root),
    canManage: root.can_manage,
    folderId: null,
    folderName: null,
  };
}

/** The first root, or the requested one, as a location. */
function keptRoot(roots: ExplorerRoot[], requested: string | null): ExplorerRoot {
  if (requested) {
    const found = roots.find((root) => root.scope === requested);
    if (found) return found;
  }
  return roots[0];
}
