/**
 * The installation's workspace presets, read from `GET /v1/selfhost/info`.
 *
 * Today the only preset the host names is Ato Mail: an Instance ID under
 * `workspace.presets.mail`. The field is new, so an older host answers
 * nothing — that is not an error, it is an installation where the Mail tab has
 * nothing configured yet, and the tab says so. Reading is best effort and
 * never rejects: the workspace always draws.
 */
import { SELFHOST_INFO_PATH } from "../infoClient";

export interface WorkspacePresets {
  /** The Instance the Ato Mail preset names, or null when none is configured. */
  mail: string | null;
}

export const EMPTY_WORKSPACE_PRESETS: WorkspacePresets = { mail: null };

function recordOf(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function textOf(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

/**
 * `workspace.presets.mail` from an info body, parsed defensively. Anything
 * that is not a non-empty string is "not configured".
 */
export function parseWorkspacePresets(payload: unknown): WorkspacePresets {
  const body = recordOf(payload);
  const workspace = body ? recordOf(body.workspace) : null;
  const presets = workspace ? recordOf(workspace.presets) : null;
  return { mail: presets ? textOf(presets.mail) : null };
}

type LoadOptions = {
  /** Injected in tests; the workspace uses the page's own fetch. */
  fetch?: typeof fetch;
  signal?: AbortSignal;
};

/** The presets this host names, or none. Never rejects. */
export async function loadWorkspacePresets({
  fetch: doFetch = fetch,
  signal,
}: LoadOptions = {}): Promise<WorkspacePresets> {
  try {
    const response = await doFetch(SELFHOST_INFO_PATH, {
      credentials: "same-origin",
      cache: "no-store",
      signal,
    });
    if (!response.ok) return { ...EMPTY_WORKSPACE_PRESETS };
    const payload: unknown = await response.json().catch(() => null);
    return parseWorkspacePresets(payload);
  } catch {
    return { ...EMPTY_WORKSPACE_PRESETS };
  }
}
