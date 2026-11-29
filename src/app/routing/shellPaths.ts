import { resolveSettingsSection } from "@/components/settingsSections";

/** Paths handled by the app router; static documents/assets have their own lanes. */
export function isAppShellPath(pathname: string): boolean {
  const path = pathname.replace(/\/+$/, "") || "/";
  if (["/", "/discover", "/creator", "/studio", "/desktop", "/runners", "/workspace", "/settings", "/credits", "/pricing", "/launch/return",
    "/instance-consent", "/oauth/authorize", "/oauth/instance", "/auth/callback", "/continuation/callback", "/sign-in"].includes(path)) return true;
  if (/^\/(a\/[^/]+(?:\/[^/]+)?|invite\/[^/]+|developers\/[^/]+|formations\/[A-Za-z0-9_-]{1,256}\/input)$/.test(path)) return true;
  if (/^\/apps\/[^/]+(?:\/(open|ready))?$/.test(path) && path !== "/apps/discover") return true;
  // Capsule Hub: the public registry list and one public Capsule. Both are
  // readable signed-out, and both must reach the SPA so the Worker does not
  // answer them with its unknown-path 404 document.
  if (path === "/capsules") return true;
  if (/^\/capsules\/[^/]+\/[^/]+$/.test(path)) return true;
  if (/^\/settings\/(billing\/(plans|return)|permissions\/[^/]+)$/.test(path)) return true;
  return path.startsWith("/settings/") && resolveSettingsSection(path.slice("/settings/".length)) !== null;
}
