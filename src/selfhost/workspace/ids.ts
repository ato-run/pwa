/** The DOM ids a tab and its panel share, derived from the tab key. */
function safe(key: string): string {
  return key.replace(/[^A-Za-z0-9_-]/g, "_");
}

export function workspaceTabDomId(key: string): string {
  return `workspace-tab-${safe(key)}`;
}

export function workspacePanelDomId(key: string): string {
  return `workspace-panel-${safe(key)}`;
}

/** The browsing-context name of one app tab's iframe. Unique per tab. */
export function workspaceFrameName(key: string): string {
  return `workspace-frame-${safe(key)}`;
}
