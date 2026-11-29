/**
 * `GET /v1/account/storage` — how much of this account's saved data Ato is
 * keeping, and the ceiling.
 *
 * The server measures it from the rows that exist rather than from a counter,
 * so this is a read of the truth, not of a cache: what it returns is the same
 * arithmetic the write guard applies.
 */
import { accountApiBase, fetchWithConnectionAuth } from "../app/connection";

export interface AccountStorage {
  usedBytes: number;
  metric?: "legacy" | "resource";
  includedBytes: number;
  quotaBytes: number;
  usagePercent: number;
  overageBytes: number;
  warningThreshold: number;
  strongWarningThreshold: number;
  enforcementMode: "observe_only" | "enforce";
  plan: string;
  lanes: { browserState: number; filesystemState: number };
  apps: Array<{ computeId: string; displayName: string | null; logicalBytes: number }>;
  appArtifacts: {
    logicalBytes: number;
    sourceLogicalBytes: number;
    staticClosureLogicalBytes: number;
    capsuleBundleLogicalBytes: number;
  };
}

export async function fetchAccountStorage(
  fetchImpl: typeof fetch = (...args) => fetch(...args),
): Promise<AccountStorage | null> {
  const res = await fetchWithConnectionAuth(
    `${accountApiBase()}/v1/account/storage`,
    { headers: { Accept: "application/json" } }, fetchImpl);
  // Quiet-degrading like the cloud-usage meter beside it: a signed-out or
  // older API renders no meter rather than an error nobody can act on.
  if (!res.ok) return null;
  const body = (await res.json()) as {
    used_bytes?: unknown;
    metric?: unknown;
    included_bytes?: unknown;
    usage_percent?: unknown;
    overage_bytes?: unknown;
    warning_threshold?: unknown;
    strong_warning_threshold?: unknown;
    enforcement_mode?: unknown;
    plan?: unknown;
    lanes?: { browser_state?: unknown; filesystem_state?: unknown };
    apps?: unknown[];
    app_artifacts?: {
      logical_bytes?: unknown;
      source_logical_bytes?: unknown;
      static_closure_logical_bytes?: unknown;
      capsule_bundle_logical_bytes?: unknown;
    };
  };
  if (
    typeof body.used_bytes !== "number" ||
    typeof body.included_bytes !== "number"
  ) {
    return null;
  }
  return {
    usedBytes: body.used_bytes,
    metric:body.metric === "resource" ? "resource" : "legacy",
    includedBytes: body.included_bytes,
    quotaBytes: body.included_bytes,
    usagePercent: typeof body.usage_percent === "number" ? body.usage_percent : body.used_bytes / body.included_bytes,
    overageBytes: typeof body.overage_bytes === "number" ? body.overage_bytes : Math.max(0, body.used_bytes - body.included_bytes),
    warningThreshold: typeof body.warning_threshold === "number" ? body.warning_threshold : 0.8,
    strongWarningThreshold: typeof body.strong_warning_threshold === "number" ? body.strong_warning_threshold : 0.95,
    enforcementMode: body.enforcement_mode === "enforce" ? "enforce" : "observe_only",
    plan: typeof body.plan === "string" ? body.plan : "free",
    lanes: {
      browserState: Number(body.lanes?.browser_state ?? 0),
      filesystemState: Number(body.lanes?.filesystem_state ?? 0),
    },
    apps: Array.isArray(body.apps)
      ? body.apps.flatMap((app) => typeof app === "object" && app !== null && typeof (app as { compute_id?: unknown }).compute_id === "string"
        ? [{ computeId: (app as { compute_id: string }).compute_id, displayName: typeof (app as { display_name?: unknown }).display_name === "string" ? (app as { display_name: string }).display_name : null, logicalBytes: typeof (app as { logical_bytes?: unknown }).logical_bytes === "number" ? (app as { logical_bytes: number }).logical_bytes : 0 }]
        : [])
      : [],
    appArtifacts: {
      logicalBytes: Number(body.app_artifacts?.logical_bytes ?? 0),
      sourceLogicalBytes: Number(body.app_artifacts?.source_logical_bytes ?? 0),
      staticClosureLogicalBytes: Number(body.app_artifacts?.static_closure_logical_bytes ?? 0),
      capsuleBundleLogicalBytes: Number(body.app_artifacts?.capsule_bundle_logical_bytes ?? 0),
    },
  };
}

/** "18.4 MB" — one decimal above a megabyte, none below. */
export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${Math.round(kb)} KB`;
  const mb = kb / 1024;
  if (mb < 1024) return `${mb.toFixed(1)} MB`;
  return `${(mb / 1024).toFixed(1)} GB`;
}
