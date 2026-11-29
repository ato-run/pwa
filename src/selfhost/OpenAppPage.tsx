import { useEffect, useState } from "react";
import { listPersonalApps } from "@/components/personal-apps/computeClient";
import {
  SURFACE_OPEN_FORM_TARGET,
  surfaceOpenAction,
} from "@/components/personal-apps/surfaceOpen";
import type { PersonalApp } from "@/components/personal-apps/types";
import { t } from "@/i18n/locale";

const hostLabel = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

/**
 * The same form POST the Library uses: a new tab, granted by the host. The
 * browser never holds a ticket, and this page keeps its place while the app
 * opens beside it.
 */
export function OpenAppForm({ app, label }: { app: PersonalApp; label: string }) {
  return <form method="post" action={surfaceOpenAction(app.instance_id)} {...SURFACE_OPEN_FORM_TARGET}>
    <button type="submit">{label}</button>
  </form>;
}

/**
 * Where an app host sends a browser that has no app session. `host` only
 * selects one of the signed-in owner's own apps; nothing else is read from
 * the URL.
 */
export default function OpenAppPage() {
  const host = new URLSearchParams(window.location.search).get("host") ?? "";
  const [app, setApp] = useState<PersonalApp | null | undefined>(hostLabel.test(host) ? undefined : null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!hostLabel.test(host)) return;
    const controller = new AbortController();
    listPersonalApps(controller.signal)
      .then(({ instances }) => {
        if (!Array.isArray(instances)) throw new Error("invalid_library");
        if (!controller.signal.aborted) setApp(instances.find(item => item.host_slug === host && item.role === "owner") ?? null);
      })
      .catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [host]);
  if (failed) return <><p role="alert">{t("Could not load your data.")}</p><button onClick={() => window.location.reload()}>{t("Try again")}</button></>;
  if (app === undefined) return <p role="status">{t("Loading…")}</p>;
  if (!app) return <><p>{t("This app isn't available.")}</p><a href="/">{t("Library")}</a></>;
  return <><p>{app.display_name}</p><OpenAppForm app={app} label={t("Open")} /></>;
}
