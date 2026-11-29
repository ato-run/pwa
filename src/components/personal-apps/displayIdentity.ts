/** Shorten catalogue-style names only when the owner has not renamed the app. */
export function shortAppName(name: string, defaultName: string | null | undefined): string {
  if (!defaultName || name !== defaultName) return name;
  const separator = name.search(/\s+[—–]\s+/u);
  const short = separator > 0 ? name.slice(0, separator).trim() : "";
  return short || name;
}

/** Labels only collide within the currently visible collection. Never change IDs or names. */
export function disambiguateVisibleNames(items: readonly { id: string; name: string }[]): Map<string, string> {
  const byName = new Map<string, typeof items[number][]>();
  for (const item of items) {
    const key = item.name.trim().toLocaleLowerCase();
    const group = byName.get(key) ?? [];
    group.push(item);
    byName.set(key, group);
  }
  const result = new Map<string, string>();
  for (const group of byName.values()) {
    if (group.length < 2) continue;
    for (const item of group) {
      // Compare suffixes because IDs often share a long type prefix.
      let length = Math.min(4, item.id.length);
      while (length < item.id.length && items.some(other => other.id !== item.id && other.id.slice(-length) === item.id.slice(-length))) length++;
      result.set(item.id, item.id.slice(-length));
    }
  }
  return result;
}
