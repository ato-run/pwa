/**
 * The Explorer's list of what the current location holds: folders first, then
 * the Resources filed there, with a cursor for the next page.
 *
 * The table is the desktop's; a phone draws the same rows as a one-column list
 * in the Explorer itself, so this file also holds the two row kinds and the
 * search results, which are a list on every screen.
 */
import { ChevronRight, MoreHorizontal } from "lucide-react";
import { t } from "@/i18n/locale";
import type {
  DataResourceSummary,
  DataSort,
  ExplorerFolder,
  ExplorerSearchFolder,
  ExplorerSearchResource,
} from "./client";
import {
  kindLabel,
  protocolKindLabel,
  resourceTitle,
  shortDateLabel,
} from "./labels";

export type ExplorerRow =
  | { kind: "folder"; folder: ExplorerFolder }
  | { kind: "resource"; resource: DataResourceSummary };

export type MoreState = "idle" | "loading" | "error";

/** Where a row's menu was asked for, and where it should open. */
export type RowMenuRequest = {
  row: ExplorerRow;
  trigger: HTMLElement;
  point?: { x: number; y: number };
};

function rowName(row: ExplorerRow): string {
  return row.kind === "folder" ? row.folder.name : resourceTitle(row.resource);
}

function rowKind(row: ExplorerRow): string {
  return row.kind === "folder"
    ? kindLabel({ kind: "folder" })
    : kindLabel({ kind: "resource", protocolRef: row.resource.protocol_ref });
}

function rowUpdated(row: ExplorerRow): string {
  return (
    shortDateLabel(
      row.kind === "folder" ? row.folder.updated_at : row.resource.updated_at,
    ) ?? "—"
  );
}

export function ExplorerList({
  folders,
  resources,
  sort,
  onSortChange,
  nextCursor,
  moreState,
  onLoadMore,
  onOpenFolder,
  onOpenResource,
  onRowMenu,
}: {
  folders: readonly ExplorerFolder[];
  resources: readonly DataResourceSummary[];
  sort: DataSort;
  onSortChange: (sort: DataSort) => void;
  nextCursor: string | null;
  moreState: MoreState;
  onLoadMore: () => void;
  onOpenFolder: (folder: ExplorerFolder) => void;
  onOpenResource: (resource: DataResourceSummary) => void;
  onRowMenu: (request: RowMenuRequest) => void;
}) {
  const rows: ExplorerRow[] = [
    ...folders.map(
      (folder): ExplorerRow => ({ kind: "folder", folder }),
    ),
    ...resources.map(
      (resource): ExplorerRow => ({ kind: "resource", resource }),
    ),
  ];
  const toggleNameSort = () =>
    onSortChange(sort === "name_asc" ? "updated_desc" : "name_asc");

  return (
    <div className="data-explorer-list">
      <table className="data-explorer-table">
        <thead>
          <tr>
            <th scope="col" aria-sort={sort === "name_asc" ? "ascending" : "none"}>
              <button
                type="button"
                className="data-explorer-sort"
                aria-label={t("Sort by name")}
                onClick={toggleNameSort}
              >
                {t("Name")}
              </button>
            </th>
            <th scope="col">{t("Type")}</th>
            <th
              scope="col"
              aria-sort={sort === "updated_desc" ? "descending" : "none"}
            >
              <button
                type="button"
                className="data-explorer-sort"
                aria-label={t("Sort by last updated")}
                onClick={() => onSortChange("updated_desc")}
              >
                {t("Last updated")}
              </button>
            </th>
            <th scope="col">
              <span className="data-explorer-visually-hidden">
                {t("Actions")}
              </span>
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const key =
              row.kind === "folder"
                ? "folder:" + row.folder.folder_id
                : "resource:" + row.resource.resource_id;
            const open = () => {
              if (row.kind === "folder") onOpenFolder(row.folder);
              else onOpenResource(row.resource);
            };
            return (
              <tr
                key={key}
                className="data-explorer-row"
                tabIndex={0}
                onClick={open}
                onKeyDown={(event) => {
                  if (event.key !== "Enter" && event.key !== " ") return;
                  event.preventDefault();
                  open();
                }}
                onContextMenu={(event) => {
                  event.preventDefault();
                  onRowMenu({
                    row,
                    trigger: event.currentTarget,
                    point: { x: event.clientX, y: event.clientY },
                  });
                }}
              >
                <td className="data-explorer-cell-name">
                  <span className="data-explorer-row-name">{rowName(row)}</span>
                </td>
                <td className="data-explorer-cell-kind">
                  <span className="data-explorer-row-kind">{rowKind(row)}</span>
                </td>
                <td className="data-explorer-cell-updated">
                  <span className="data-explorer-row-updated">
                    {rowUpdated(row)}
                  </span>
                </td>
                <td className="data-explorer-cell-end">
                  <span className="data-explorer-row-chevron" aria-hidden="true">
                    <ChevronRight size={16} />
                  </span>
                  <button
                    type="button"
                    className="data-explorer-row-more"
                    aria-label={t("More actions")}
                    onClick={(event) => {
                      event.stopPropagation();
                      onRowMenu({ row, trigger: event.currentTarget });
                    }}
                  >
                    <MoreHorizontal aria-hidden="true" size={16} />
                  </button>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>

      {nextCursor ? (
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
            onClick={onLoadMore}
          >
            {moreState === "loading" ? t("Loading…") : t("Load more")}
          </button>
        </div>
      ) : null}
    </div>
  );
}

/**
 * What a search found: the folders and the Resources whose names match, each
 * with where it is filed. Choosing a folder navigates there; a Resource opens.
 */
export function ExplorerSearchResults({
  folders,
  resources,
  rootNameFor,
  onOpenFolder,
  onOpenResource,
}: {
  folders: readonly ExplorerSearchFolder[];
  resources: readonly ExplorerSearchResource[];
  rootNameFor: (scope: string) => string;
  onOpenFolder: (folder: ExplorerSearchFolder) => void;
  onOpenResource: (resource: ExplorerSearchResource) => void;
}) {
  const placeOf = (scope: string, path: ReadonlyArray<{ name: string }>) =>
    [rootNameFor(scope), ...path.map((entry) => entry.name)]
      .filter((part) => part !== "")
      .join(" › ");
  return (
    <ul className="data-explorer-search-list">
      {folders.map((folder) => (
        <li key={"folder:" + folder.scope + ":" + folder.folder_id}>
          <button
            type="button"
            className="data-explorer-search-row"
            onClick={() => onOpenFolder(folder)}
          >
            <span className="data-explorer-search-name">
              {folder.name}
              <span className="data-explorer-search-kind">
                {kindLabel({ kind: "folder" })}
              </span>
            </span>
            <span className="data-explorer-search-place">
              {placeOf(folder.scope, folder.path)}
            </span>
          </button>
        </li>
      ))}
      {resources.map((entry) => (
        <li key={"resource:" + entry.scope + ":" + entry.resource.resource_id}>
          <button
            type="button"
            className="data-explorer-search-row"
            onClick={() => onOpenResource(entry)}
          >
            <span className="data-explorer-search-name">
              {resourceTitle(entry.resource)}
              <span className="data-explorer-search-kind">
                {protocolKindLabel(entry.resource.protocol_ref)}
              </span>
            </span>
            <span className="data-explorer-search-place">
              {placeOf(entry.scope, entry.path)}
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}
