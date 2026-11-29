/**
 * The app chooser: which app opens this Resource.
 *
 * The API lists the apps that can open it — those already bound to it and those
 * that declare a matching Data Port — and the person picks one. Expressing a
 * preference is the one write here, and only when the box says so; the chooser
 * never creates a Binding or a Grant. With nothing to choose from, the Library
 * is where a person adds an app.
 */
import { AppIcon } from "@/components/personal-apps/AppIcon";
import { t } from "@/i18n/locale";
import type {
  ExplorerAppCandidate,
  ExplorerResourceApps,
} from "./client";
import { Modal } from "./Modal";

export function OpenResourceDialog({
  title,
  apps,
  state,
  mode,
  always,
  busy = false,
  error = null,
  onAlwaysChange,
  onOpenCandidate,
  onClearDefault,
  onOpenLibrary,
  onClose,
}: {
  title: string;
  apps: ExplorerResourceApps | null;
  state: "loading" | "ready" | "error";
  /** "choose" is ほかのアプリで開く: the current default is marked and clearable. */
  mode: "open" | "choose";
  always: boolean;
  busy?: boolean;
  error?: string | null;
  onAlwaysChange: (value: boolean) => void;
  onOpenCandidate: (candidate: ExplorerAppCandidate) => void;
  onClearDefault: () => void;
  onOpenLibrary: () => void;
  onClose: () => void;
}) {
  const candidates = apps?.candidates ?? [];
  const defaultInstanceId = apps?.default_instance_id ?? null;
  return (
    <Modal label={t("Open with")} onClose={onClose}>
      <h3>{t("Open with")}</h3>
      <p className="data-explorer-muted">{title}</p>
      {state === "loading" ? (
        <p className="data-explorer-muted" role="status">
          {t("Loading…")}
        </p>
      ) : null}
      {error ? (
        <p className="data-explorer-error" role="alert">
          {error}
        </p>
      ) : null}
      {state === "ready" && candidates.length === 0 ? (
        <>
          <p>{t("No apps can open this data.")}</p>
          <div className="data-explorer-dialog-actions">
            <button
              type="button"
              className="data-explorer-action"
              onClick={onClose}
            >
              {t("Cancel")}
            </button>
            <button
              type="button"
              className="data-explorer-action data-explorer-action--primary"
              onClick={onOpenLibrary}
            >
              {t("Open the library")}
            </button>
          </div>
        </>
      ) : null}
      {state === "ready" && candidates.length > 0 ? (
        <>
          <ul className="data-explorer-candidates">
            {candidates.map((candidate) => (
              <li key={candidate.instance_id}>
                <button
                  type="button"
                  className="data-explorer-candidate"
                  disabled={busy || !candidate.can_use}
                  onClick={() => onOpenCandidate(candidate)}
                >
                  <AppIcon
                    name={candidate.display_name || candidate.instance_id}
                    seed={candidate.instance_id}
                    size={28}
                    color={candidate.icon_color}
                    glyph={candidate.icon_glyph}
                    imageUrl={candidate.icon_image_path}
                    listingIconUrl={candidate.listing_icon_url}
                  />
                  <span className="data-explorer-candidate-name">
                    {candidate.display_name || t("App")}
                  </span>
                  {candidate.connected ? (
                    <span className="data-explorer-badge">
                      {t("Connected")}
                    </span>
                  ) : null}
                  {candidate.instance_id === defaultInstanceId ? (
                    <span className="data-explorer-badge">
                      {t("Default")}
                    </span>
                  ) : null}
                </button>
              </li>
            ))}
          </ul>
          <label className="data-explorer-checkbox">
            <input
              type="checkbox"
              checked={always}
              disabled={busy}
              onChange={(event) => onAlwaysChange(event.target.checked)}
            />
            {t("Always open with this app")}
          </label>
          {mode === "choose" && defaultInstanceId ? (
            <div className="data-explorer-dialog-actions">
              <button
                type="button"
                className="data-explorer-link"
                disabled={busy}
                onClick={onClearDefault}
              >
                {t("Clear default app")}
              </button>
            </div>
          ) : null}
          <div className="data-explorer-dialog-actions">
            <button
              type="button"
              className="data-explorer-action"
              disabled={busy}
              onClick={onClose}
            >
              {t("Cancel")}
            </button>
          </div>
        </>
      ) : null}
    </Modal>
  );
}
