/**
 * The ways a Library offers to add an app.
 *
 * The hosted Library has one — its import flow. A self-hosted installation
 * asks its host (`GET /v1/selfhost/info` → `library.add_sources`) and offers
 * whatever the administrator enabled, in the order given: the installation's
 * own import page, and links to places that hand an app over (a Discover page,
 * a Capsule Hub). This module is the vocabulary and the validation; the
 * transport lives in the self-hosted client.
 */

/** One way to add an app. */
export type LibraryAddSource =
  | { kind: "import" }
  | { kind: "link"; id: string; label: string; url: string };

/**
 * What the Library offers when the host does not say: the one way it has
 * always had. An older host does not answer `/v1/selfhost/info`, and a host
 * that answers without `library` has not described any way either.
 */
export const DEFAULT_LIBRARY_ADD_SOURCES: readonly LibraryAddSource[] = [
  { kind: "import" },
];

const MAX_ID = 200;
const MAX_LABEL = 80;
const MAX_URL = 2048;

function text(value: unknown, max: number): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > max) return null;
  return trimmed;
}

/**
 * An absolute `https:` URL, or null.
 *
 * The tile opens it in a new tab, so the scheme is the one thing that must not
 * be taken on trust: a host that sent `javascript:` would be asking this page
 * to run its code.
 */
function httpsUrl(value: unknown): string | null {
  const raw = text(value, MAX_URL);
  if (raw === null) return null;
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    return null;
  }
  if (parsed.protocol !== "https:" || !parsed.hostname) return null;
  return parsed.href;
}

/**
 * The sources the host sent, in its order.
 *
 * Rows this Library cannot draw are dropped: an unknown `kind` is a newer
 * host describing something this build does not know how to offer, and a link
 * that is not https is not a place a tab may be sent to. If nothing usable
 * remains, the Library keeps its own import — a tile that does nothing would
 * be worse than the old behaviour.
 */
export function normalizeLibraryAddSources(
  value: unknown,
): LibraryAddSource[] {
  const sources: LibraryAddSource[] = [];
  if (Array.isArray(value)) {
    for (const entry of value) {
      if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue;
      const row = entry as Record<string, unknown>;
      if (row.kind === "import") {
        sources.push({ kind: "import" });
        continue;
      }
      if (row.kind !== "link") continue;
      const id = text(row.id, MAX_ID);
      const label = text(row.label, MAX_LABEL);
      const url = httpsUrl(row.url);
      if (id === null || label === null || url === null) continue;
      sources.push({ kind: "link", id, label, url });
    }
  }
  return sources.length > 0 ? sources : [...DEFAULT_LIBRARY_ADD_SOURCES];
}
