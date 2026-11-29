/**
 * The Explorer's left pane: the roots, and the folders of each root that has
 * been opened.
 *
 * Roots are a person's data, one entry per organization, then the shared data.
 * A scope's folders are fetched the first time the scope is expanded or
 * navigated to; the tree nests them by `parent_id` to any depth. The state of
 * which nodes are open lives in the Explorer, so a reload of the tab keeps it.
 */
import {
  Building2,
  ChevronDown,
  ChevronRight,
  Folder,
  FolderOpen,
  User,
  Users,
} from "lucide-react";
import { t } from "@/i18n/locale";
import type { ExplorerFolder } from "./client";
import { rootKindOf, rootLabel } from "./labels";

/** One root the tree draws. */
export type TreeRoot = {
  scope: string;
  kind: string;
  name: string | null;
  canManage: boolean;
};

/** The Explorer's current location. */
export type TreeLocation = { scope: string; folderId: string | null };

export function rootExpandedKey(scope: string): string {
  return "root:" + scope;
}

export function folderExpandedKey(scope: string, folderId: string): string {
  return "folder:" + scope + ":" + folderId;
}

function childrenOf(
  folders: readonly ExplorerFolder[],
  parentId: string | null,
): ExplorerFolder[] {
  return folders.filter((folder) => (folder.parent_id ?? null) === parentId);
}

function RootIcon({ kind }: { kind: string }) {
  const resolved = rootKindOf(kind);
  if (resolved === "user") return <User aria-hidden="true" size={16} />;
  if (resolved === "shared") return <Users aria-hidden="true" size={16} />;
  return <Building2 aria-hidden="true" size={16} />;
}

function FolderNodes({
  scope,
  parentId,
  depth,
  folders,
  expanded,
  current,
  onToggleFolder,
  onNavigate,
}: {
  scope: string;
  parentId: string | null;
  depth: number;
  folders: readonly ExplorerFolder[];
  expanded: Readonly<Record<string, boolean>>;
  current: TreeLocation | null;
  onToggleFolder: (scope: string, folderId: string) => void;
  onNavigate: (scope: string, folderId: string | null) => void;
}) {
  return (
    <>
      {childrenOf(folders, parentId).map((folder) => {
        const hasChildren = childrenOf(folders, folder.folder_id).length > 0;
        const open =
          expanded[folderExpandedKey(scope, folder.folder_id)] === true;
        const active =
          current?.scope === scope && current.folderId === folder.folder_id;
        return (
          <div key={folder.folder_id} className="data-explorer-tree-node">
            <div
              className={
                active
                  ? "data-explorer-tree-row data-explorer-tree-row--current"
                  : "data-explorer-tree-row"
              }
            >
              {hasChildren ? (
                <button
                  type="button"
                  className="data-explorer-tree-toggle"
                  aria-label={open ? t("Collapse") : t("Expand")}
                  onClick={() => onToggleFolder(scope, folder.folder_id)}
                >
                  {open ? (
                    <ChevronDown aria-hidden="true" size={14} />
                  ) : (
                    <ChevronRight aria-hidden="true" size={14} />
                  )}
                </button>
              ) : (
                <span className="data-explorer-tree-spacer" aria-hidden="true" />
              )}
              <button
                type="button"
                className="data-explorer-tree-label"
                style={{ paddingLeft: 6 + depth * 14 }}
                aria-current={active ? "true" : undefined}
                onClick={() => onNavigate(scope, folder.folder_id)}
              >
                {active ? (
                  <FolderOpen aria-hidden="true" size={16} />
                ) : (
                  <Folder aria-hidden="true" size={16} />
                )}
                <span className="data-explorer-tree-name">{folder.name}</span>
              </button>
            </div>
            {open && hasChildren ? (
              <FolderNodes
                scope={scope}
                parentId={folder.folder_id}
                depth={depth + 1}
                folders={folders}
                expanded={expanded}
                current={current}
                onToggleFolder={onToggleFolder}
                onNavigate={onNavigate}
              />
            ) : null}
          </div>
        );
      })}
    </>
  );
}

export function FolderTree({
  roots,
  expanded,
  foldersByScope,
  loadingScopes,
  current,
  onToggleRoot,
  onToggleFolder,
  onNavigate,
}: {
  roots: readonly TreeRoot[];
  expanded: Readonly<Record<string, boolean>>;
  foldersByScope: Readonly<Record<string, ExplorerFolder[]>>;
  loadingScopes: Readonly<Record<string, boolean>>;
  current: TreeLocation | null;
  onToggleRoot: (root: TreeRoot) => void;
  onToggleFolder: (scope: string, folderId: string) => void;
  onNavigate: (scope: string, folderId: string | null) => void;
}) {
  return (
    <nav className="data-explorer-tree" aria-label={t("Folders")}>
      {roots.map((root) => {
        const kind = rootKindOf(root.kind);
        // Shared data is a flat list somebody else owns; there is nothing in it
        // to open or fold.
        const expandable = kind !== "shared";
        const open = expanded[rootExpandedKey(root.scope)] === true;
        const folders = foldersByScope[root.scope] ?? [];
        const active = current?.scope === root.scope && current.folderId === null;
        return (
          <div key={root.scope} className="data-explorer-tree-root">
            <div
              className={
                active
                  ? "data-explorer-tree-row data-explorer-tree-row--root data-explorer-tree-row--current"
                  : "data-explorer-tree-row data-explorer-tree-row--root"
              }
            >
              {expandable ? (
                <button
                  type="button"
                  className="data-explorer-tree-toggle"
                  aria-label={open ? t("Collapse") : t("Expand")}
                  aria-expanded={open}
                  onClick={() => onToggleRoot(root)}
                >
                  {open ? (
                    <ChevronDown aria-hidden="true" size={14} />
                  ) : (
                    <ChevronRight aria-hidden="true" size={14} />
                  )}
                </button>
              ) : (
                <span className="data-explorer-tree-spacer" aria-hidden="true" />
              )}
              <button
                type="button"
                className="data-explorer-tree-label data-explorer-tree-label--root"
                aria-current={active ? "true" : undefined}
                onClick={() => onNavigate(root.scope, null)}
              >
                <RootIcon kind={root.kind} />
                <span className="data-explorer-tree-name">{rootLabel(root)}</span>
              </button>
            </div>
            {expandable && open ? (
              loadingScopes[root.scope] && folders.length === 0 ? (
                <p className="data-explorer-tree-status" role="status">
                  {t("Loading…")}
                </p>
              ) : (
                <FolderNodes
                  scope={root.scope}
                  parentId={null}
                  depth={0}
                  folders={folders}
                  expanded={expanded}
                  current={current}
                  onToggleFolder={onToggleFolder}
                  onNavigate={onNavigate}
                />
              )
            ) : null}
          </div>
        );
      })}
    </nav>
  );
}
