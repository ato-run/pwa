/**
 * The self-hosted installation's own facts for the Library.
 *
 * `GET /v1/selfhost/info` carries what the host lets this installation offer;
 * today that is `library.add_sources`, the ways to add an app. An older host
 * does not answer the route at all, and an API that does not send `library`
 * yet has not described any way: both mean the Library's own import, exactly
 * as before. Reading is best effort — the Library always draws.
 */
import {
  DEFAULT_LIBRARY_ADD_SOURCES,
  normalizeLibraryAddSources,
  type LibraryAddSource,
} from "@/components/personal-apps/addAppSources";

export const SELFHOST_INFO_PATH = "/v1/selfhost/info";

type LoadOptions = {
  /** Injected in tests; the screen uses the page's own fetch. */
  fetch?: typeof fetch;
  signal?: AbortSignal;
};

/** `library.add_sources` from an info body, or undefined when it is absent. */
function addSourcesOf(payload: unknown): unknown {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return undefined;
  }
  const library = (payload as Record<string, unknown>).library;
  if (!library || typeof library !== "object" || Array.isArray(library)) {
    return undefined;
  }
  return (library as Record<string, unknown>).add_sources;
}

/** The ways this host enables. Never rejects. */
export async function loadLibraryAddSources({
  fetch: doFetch = fetch,
  signal,
}: LoadOptions = {}): Promise<LibraryAddSource[]> {
  try {
    const response = await doFetch(SELFHOST_INFO_PATH, {
      credentials: "same-origin",
      cache: "no-store",
      signal,
    });
    if (!response.ok) return [...DEFAULT_LIBRARY_ADD_SOURCES];
    const payload: unknown = await response.json();
    return normalizeLibraryAddSources(addSourcesOf(payload));
  } catch {
    return [...DEFAULT_LIBRARY_ADD_SOURCES];
  }
}
