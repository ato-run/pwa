/** Migrate only known legacy Home selectors; preserve launch and other state. */
export function canonicalHomeUrl(pathname: string, search: string, hash = ""): string | null {
  if (pathname !== "/") return null;
  const query = new URLSearchParams(search);
  if (query.has("c")) return null;
  const fragment = new URLSearchParams(hash.startsWith("#") ? hash.slice(1) : hash);
  const queryViews = query.getAll("view");
  const fragmentViews = fragment.getAll("view");
  const known = (v: string | undefined): v is "discover" | "my-apps" => v === "discover" || v === "my-apps";
  const fromQuery = queryViews.length === 1 && known(queryViews[0]) ? queryViews[0] : undefined;
  const fromHash = fragmentViews.length === 1 && known(fragmentViews[0]) ? fragmentViews[0] : undefined;
  if (!fromQuery && !fromHash) return null;
  if (fromQuery) query.delete("view");
  if (fromHash) fragment.delete("view");
  const target = (fromQuery ?? fromHash) === "discover" ? "/discover" : "/";
  const q = query.toString(), h = fragment.toString();
  return target + (q ? `?${q}` : "") + (h ? `#${h}` : "");
}
