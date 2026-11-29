import { useEffect, useRef, useState } from "react";
import { t, useLocale } from "@/i18n/locale";
import { computeClient } from "./computeClient";
import type { PersonalApp } from "./types";
export type PublishedAppUpdate = {
  publication_id: string;
  publication_version: number;
  from_schema_id: string;
  to_schema_id: string;
  compatible: boolean;
  reason: string | null;
  runnable: boolean;
};
export default function PublishedAppUpdateControl({
  app,
  onUpdated,
}: {
  app: PersonalApp;
  onUpdated: () => void;
}) {
  useLocale();
  const [update, setUpdate] = useState<PublishedAppUpdate | null>(null);
  const [confirm, setConfirm] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState<string | null>(null);
  const inFlight = useRef(false);
  useEffect(() => {
    const controller = new AbortController();
    setUpdate(null);
    setError(null);
    setConfirm(false);
    computeClient
      .publishedUpdate(app.instance_id, controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) setUpdate(result.update);
      })
      .catch((cause) => {
        if (!controller.signal.aborted)
          setError(
            cause instanceof Error
              ? cause.message
              : "Couldn’t check for updates.",
          );
      });
    return () => controller.abort();
  }, [app.instance_id, app.schema_id]);
  async function adopt() {
    if (!update || inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError(null);
    try {
      await computeClient.applySchema({
        instanceId: app.instance_id,
        toSchemaId: update.to_schema_id,
        expectedFromSchemaId: update.from_schema_id,
        publication: {
          id: update.publication_id,
          version: update.publication_version,
        },
      });
      setUpdate(null);
      setConfirm(false);
      onUpdated();
    } catch {
      setError(
        "This version could not be applied. Reload to check the publication and your app; your saved data is kept.",
      );
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }
  if (!update && !error) return null;
  return (
    <div className="app-panel-update">
      {update ? (
        <>
          <p>{t("A published update is available.")}</p>
          {confirm ? (
            <>
              <p>
                {t(
                  "Use the published version with your existing saved data? Other copies stay on their current version.",
                )}
              </p>
              <button
                type="button"
                className="wizard-btn wizard-btn--primary"
                disabled={busy}
                onClick={() => void adopt()}
              >
                {busy ? t("Updating…") : t("Update")}
              </button>
              <button
                type="button"
                className="wizard-btn wizard-btn--ghost"
                disabled={busy}
                onClick={() => setConfirm(false)}
              >
                {t("Cancel")}
              </button>
            </>
          ) : (
            <button
              type="button"
              className="wizard-btn"
              disabled={!update.compatible || !update.runnable}
              onClick={() => setConfirm(true)}
            >
              {t("Review published update")}
            </button>
          )}
          {!update.compatible || !update.runnable ? (
            <p role="status">
              {t(
                "This version cannot currently preserve your data or run in this environment.",
              )}
            </p>
          ) : null}
        </>
      ) : null}
      {error ? <p role="alert">{t(error)}</p> : null}
    </div>
  );
}
