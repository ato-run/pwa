/**
 * The self-hosted Library's team Spaces.
 *
 * A Space is an organization whose Instances this installation shares into the
 * Library. The instance list says which Space each Instance belongs to
 * (`PersonalApp.space`); this endpoint lists the person's own Spaces, so the
 * Library can head each group with the organization's name.
 *
 * Same-origin, like the rest of the self-hosted API: the host resolves the
 * signed-in person from its own cookie session.
 */

export interface SelfhostSpace {
  organization_id: string;
  name: string;
  slug: string;
  role: string;
}

const SPACES_PATH = "/v1/selfhost/spaces";

function isSpace(value: unknown): value is SelfhostSpace {
  if (!value || typeof value !== "object") return false;
  const row = value as Record<string, unknown>;
  return (
    typeof row.organization_id === "string" &&
    row.organization_id.length > 0 &&
    typeof row.name === "string" &&
    row.name.length > 0 &&
    typeof row.slug === "string" &&
    typeof row.role === "string"
  );
}

/**
 * The Spaces the signed-in person belongs to.
 *
 * An installation that predates the route answers 404; that is "this host has
 * no Spaces", not an error to put in front of the person.
 */
export async function listSelfhostSpaces(
  signal?: AbortSignal,
): Promise<SelfhostSpace[]> {
  const response = await fetch(SPACES_PATH, {
    credentials: "same-origin",
    cache: "no-store",
    signal,
  });
  if (response.status === 404) return [];
  if (!response.ok) {
    throw new Error(`selfhost_spaces_http_${response.status}`);
  }
  const payload: unknown = await response.json().catch(() => null);
  if (!Array.isArray(payload)) return [];
  return payload.filter(isSpace);
}
