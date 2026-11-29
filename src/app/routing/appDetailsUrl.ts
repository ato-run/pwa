// URL forms for one app: its details sheet (`?detail=<kind:id>&tab=`) and its
// Preview page (`/?c=`). Pure and catalogue-free, so the Library and the router
// use them whether or not a Discover catalogue is part of the build.
import type { AppDetailsState, AppDetailsTab, DiscoverySelection } from "./appTargets";

const SAFE_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;

function singleParam(params: URLSearchParams, name: string): string | null {
  const values = params.getAll(name);
  return values.length === 1 ? values[0] : null;
}

export function parseDiscoverySelection(
  value: string | null,
): DiscoverySelection | null {
  if (!value) return null;
  const separator = value.indexOf(":");
  if (separator < 0) return null;
  const kind = value.slice(0, separator);
  const id = value.slice(separator + 1);
  if (kind === "capsule") {
    const parts = id.split("/");
    return parts.length <= 2 &&
      parts.every((part) => SAFE_ID.test(part) && part !== "." && part !== "..")
      ? { kind, id }
      : null;
  }
  if (!SAFE_ID.test(id)) return null;
  if (kind === "instance") {
    return /^cinst_[A-Za-z0-9]+$/.test(id) ? { kind, id } : null;
  }
  if (kind === "discover" || kind === "preset") return { kind, id };
  return null;
}

/**
 * Preview is its own page: `/?c=<app>`. A Discover listing is its bare ID;
 * other apps keep their kind (`c=instance:cinst_…`, `c=capsule:alice/x`).
 * `?view=discover&app=<kind:id>` is the older form and still opens Preview.
 */
export function parsePreviewParam(
  value: string | null,
): DiscoverySelection | null {
  if (!value) return null;
  if (value.includes(":")) return parseDiscoverySelection(value);
  return SAFE_ID.test(value) ? { kind: "discover", id: value } : null;
}

export function previewParamValue(selection: DiscoverySelection): string {
  return selection.kind === "discover" && SAFE_ID.test(selection.id)
    ? selection.id
    : `${selection.kind}:${selection.id}`;
}

/** The Preview page's URL for one app. */
export function previewNavigationTarget(selection: DiscoverySelection): string {
  return `/?${new URLSearchParams({ c: previewParamValue(selection) }).toString()}`;
}

/** Details are independent of the central selection and of the Home pane. */
export function parseAppDetailsUrl(
  pathname: string,
  search: string,
): AppDetailsState | null {
  if (pathname !== "/" && pathname !== "/discover") return null;
  const params = new URLSearchParams(search);
  const target = parseDiscoverySelection(singleParam(params, "detail"));
  if (!target) return null;
  const raw = singleParam(params, "tab");
  const tab: AppDetailsTab =
    raw === "app" ||
    raw === "data" ||
    raw === "permissions" ||
    raw === "source" ||
    raw === "comments" ||
    (raw === "reviews" && target.kind !== "instance")
      ? raw
      : "overview";
  return { target, tab };
}

/** Canonical target for a legacy /apps/<instance> deep link.
 *
 * The detail is a modal on the home/Discover surface, not a page. Links that
 * predate that normalisation (or were copied from an older build) must land on
 * the same app rather than the 404 fallback.
 */
export function legacyInstanceDetailTarget(instanceId: string): string {
  return detailsNavigationTarget(
    { kind: "instance", id: instanceId },
    "overview",
    "/?view=my-apps",
  );
}

export function detailsNavigationTarget(
  target: DiscoverySelection,
  tab: AppDetailsTab = "overview",
  base = "/discover",
): string {
  const url = new URL(base, "https://ato.run");
  if (url.pathname !== "/discover") url.pathname = "/";
  if (url.pathname === "/" && !url.searchParams.has("c")) {
    const view = url.searchParams.get("view");
    if (view === "discover") url.pathname = "/discover";
    if (view === "discover" || view === "my-apps") url.searchParams.delete("view");
  }
  url.hash = "";
  if (url.searchParams.get("detail") !== `${target.kind}:${target.id}`) {
    url.searchParams.delete("qa_report");
    url.searchParams.delete("qa_attempt");
  }
  if (tab !== "reviews") url.searchParams.delete("qa_report");
  url.searchParams.set("detail", `${target.kind}:${target.id}`);
  if (tab === "overview") url.searchParams.delete("tab");
  else url.searchParams.set("tab", tab);
  return url.pathname + url.search;
}

export function instanceDetailsTarget(
  id: string,
  tab: AppDetailsTab = "overview",
): string {
  return detailsNavigationTarget({ kind: "instance", id }, tab);
}
