/**
 * The words the folder Explorer puts on API values.
 *
 * Kept away from the components so a name, a date or a refusal is translated
 * exactly once: the tree, the list, the dialogs and the properties panel all
 * draw the same API answer with the same sentence.
 */
import { getLocale, t } from "@/i18n/locale";
import { SelfhostApiError } from "../selfhostApi";
import type {
  ConnectedApp,
  DataOwnerSummary,
  DataResourceGrant,
  DataResourceSummary,
  ExplorerFolderPathEntry,
  ExplorerRootKind,
  GrantPermissions,
} from "./client";

/** What a root's `kind` is, treating an unknown newer kind as an owner's folder. */
export function rootKindOf(kind: string): ExplorerRootKind {
  if (kind === "user" || kind === "organization" || kind === "shared") {
    return kind;
  }
  return "organization";
}

/** The name to show for a root when the API did not name it. */
export function rootLabel(root: { name: string | null; kind: string }): string {
  // The person's own root and the shared list are named by what they are, in
  // the person's language; an organization's root carries its own name.
  switch (rootKindOf(root.kind)) {
    case "user":
      return t("Your data");
    case "shared":
      return t("Shared data");
    default:
      return root.name || t("Team");
  }
}

/** The person's own row says You; every other owner says who it is. */
export function ownerLabel(resource: { owner: DataOwnerSummary }): string {
  if (resource.owner.kind === "personal") return t("You");
  const named = resource.owner.display_name;
  if (named) return named;
  switch (resource.owner.kind) {
    case "organization":
      return t("Team");
    case "remote":
      return t("Another installation");
    case "user":
      return t("Another person");
    default:
      // A newer API may name a kind this build has no sentence for. The row is
      // still drawable, and saying so is better than dropping it.
      return t("Another person");
  }
}

/** A stored timestamp as a full date and time in the person's language. */
export function updatedLabel(value: string | null): string | null {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString(getLocale());
}

/** A stored timestamp as a short month/day (with the year when it is not this one). */
export function shortDateLabel(value: string | null): string | null {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  const options: Intl.DateTimeFormatOptions = {
    month: "numeric",
    day: "numeric",
  };
  if (date.getFullYear() !== new Date().getFullYear()) {
    options.year = "numeric";
  }
  return date.toLocaleDateString(getLocale(), options);
}

/** What a Resource's title is drawn from: a list row, a search row or the details. */
export interface ResourceTitleSource {
  display_name: string | null;
  owner: DataOwnerSummary;
  connected_apps: ReadonlyArray<{
    display_name?: string | null;
    app_display_name?: string | null;
  }>;
}

/**
 * The name to show for a Resource.
 *
 * An app's provisioner names the data it creates by whose it is: a personal
 * Resource is literally "Personal" and a team one is named after its
 * organization (display_name equals the owner's display_name). Apps show
 * those names in their own pickers, so they stay; here the owner is already
 * shown separately, so such a Resource is titled by the app that uses it.
 * A name a person gave the Resource is always kept.
 */
export function resourceTitle(resource: ResourceTitleSource): string {
  const first = resource.connected_apps[0];
  const appName = first?.display_name ?? first?.app_display_name ?? null;
  const placeholder =
    (resource.owner.kind === "personal" &&
      resource.display_name === "Personal") ||
    (resource.owner.kind === "organization" &&
      resource.owner.display_name !== null &&
      resource.display_name === resource.owner.display_name);
  if (placeholder && appName) return appName;
  return resource.display_name || t("Untitled data");
}

/**
 * The kind of data a Resource holds, in a word.
 *
 * The protocol is what says it: a task board draws differently from a plain
 * document, and the Explorer names that rather than drawing the contents.
 */
export function protocolKindLabel(protocolRef: string): string {
  return protocolRef === "todo.board@1" ? t("Task board") : t("Data");
}

/** A connected app's permission in a word, without its operation names. */
export function permissionLabel(app: ConnectedApp): string {
  if (app.scope_kind === "operations") return t("Operations only");
  return app.max_access === "read" ? t("Read only") : t("Read & write");
}

/** The permission chips one grant carries. */
export function permissionLabels(permissions: GrantPermissions): string[] {
  const labels: string[] = [];
  if (permissions.read) labels.push(t("Read"));
  if (permissions.write) labels.push(t("Write"));
  if (permissions.connect) labels.push(t("Connect"));
  if (permissions.manage) labels.push(t("Manage"));
  return labels;
}

/** Who a grant is for, in words, with the ID the API uses to name it. */
export function grantSubjectLabel(grant: DataResourceGrant): string {
  const kind =
    grant.subject_kind === "instance"
      ? t("App")
      : grant.subject_kind === "organization"
        ? t("Organization")
        : t("Person");
  return kind + " · " + grant.subject_id;
}

/** Where a search result is filed: the root and the folders above it. */
export function pathLabel(path: ReadonlyArray<ExplorerFolderPathEntry>): string {
  return path.map((entry) => entry.name).join(" › ");
}

/** Whether a refusal says the folder name is already used by a sibling. */
export function isFolderNameTaken(cause: unknown): boolean {
  return cause instanceof SelfhostApiError && cause.code === "folder_name_taken";
}

/** Whether a refusal says the folder name is not one the API accepts. */
export function isInvalidFolderName(cause: unknown): boolean {
  return cause instanceof SelfhostApiError && cause.code === "invalid_folder_name";
}

/**
 * What a refused folder or placement action means to the person reading it.
 *
 * Every folder refusal has one meaning, so the dialog or the list can say what
 * went wrong instead of showing the code.
 */
export function explorerRefusal(
  cause: unknown,
  what: "folder" | "data" = "folder",
): string {
  if (cause instanceof SelfhostApiError) {
    switch (cause.code) {
      case "invalid_folder_name":
        return t("Enter a folder name of 1–100 characters.");
      case "folder_name_taken":
        return t("A folder with that name already exists.");
      case "folder_cycle":
        return t("You cannot move a folder into itself.");
      case "folder_depth_exceeded":
        return t("Folders cannot be nested any deeper.");
      case "folder_scope_mismatch":
        return t("You cannot move it out of its owner's data.");
      case "folder_not_found":
        return t("This folder could not be found.");
      case "folder_forbidden":
        return t("You cannot change this folder.");
    }
    if (cause.status === 403) {
      return what === "data"
        ? t("You cannot change this data.")
        : t("You cannot change this folder.");
    }
    if (cause.status === 404) return t("This folder could not be found.");
  }
  return t("The action could not be completed. Try again.");
}

/** Whether a deletion moved any Resource, for the confirmation notice. */
export function movedResourcesNotice(
  count: number,
  destination: string,
): string {
  return count === 1
    ? t("1 item was moved to {{value0}}.", { value0: destination })
    : t("{{value0}} items were moved to {{value1}}.", {
        value0: count,
        value1: destination,
      });
}

/** The list row's second column: what a folder or a Resource is. */
export function kindLabel(row: {
  kind: "folder" | "resource";
  protocolRef?: string;
}): string {
  return row.kind === "folder" ? t("Folder") : protocolKindLabel(row.protocolRef ?? "");
}

/** How many folders a Resource search row says it is in, for its title attribute. */
export function resourceSearchMeta(resource: DataResourceSummary): string {
  const changed = shortDateLabel(resource.updated_at);
  return changed ? t("Updated {{value0}}", { value0: changed }) : "";
}
