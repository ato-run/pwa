// The document title: what the tab, the history entry and a bookmark call the
// current screen. The route table names most screens; a distribution's own
// routes name themselves; and a signed-out home stands where another route
// would be, so its title cannot come from the route alone.
import { t } from "@/i18n/locale";

/** The tab/history identity of a core route. null leaves an intentional title alone. */
export function coreRouteTitle(route: string, siteName: string): string | null {
  if (route === "/") return `${t("Library")} — ${siteName}`;
  if (route === "/sign-in") return `${t("Sign in")} — ${siteName}`;
  if (route === "/settings" || route.startsWith("/settings/"))
    return `${t("Settings")} — ${siteName}`;
  if (route === "/runners") return `${t("Runners")} — ${siteName}`;
  return null;
}

/**
 * Resolve the title for the current render. A distribution's registered title
 * wins, including an explicit null ("leave it alone"); otherwise a signed-out
 * home is the sign-in screen whatever route it stands in for, and the core
 * names the rest of the routes.
 */
export function documentTitle({ route, siteName, registered, signedOutHome }: {
  route: string;
  siteName: string;
  registered: string | null | undefined;
  /** Whether this render is the distribution's signed-out home. */
  signedOutHome: boolean;
}): string | null {
  if (registered !== undefined) return registered;
  if (signedOutHome) return `${t("Sign in")} — ${siteName}`;
  return coreRouteTitle(route, siteName);
}
