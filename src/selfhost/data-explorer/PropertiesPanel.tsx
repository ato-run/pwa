/**
 * One Resource's properties, beside the list (or on its own screen on a phone)
 * and only while somebody asked for them.
 *
 * It is the technical and ownership side of a Resource — who owns it, which
 * apps use it, which grants exist, and the few management actions the API
 * permits — never its contents: the app that uses the data shows those.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { t, useLocale } from "@/i18n/locale";
import { formatBytes } from "@/api/storageClient";
import {
  deleteDataResource,
  downloadDataResource,
  isDataResourceConflict,
  isDataResourceNotFound,
  loadResourceDescription,
  loadResourceDetails,
  loadResourceDocument,
  renameDataResource,
  revokeDataResourceGrant,
  type DataResourceDetails,
  type DataResourceGrant,
  type DataResourceSummary,
} from "./client";
import {
  grantSubjectLabel,
  ownerLabel,
  permissionLabel,
  permissionLabels,
  resourceTitle,
  shortDateLabel,
  updatedLabel,
} from "./labels";

/** The fixed ceiling of the raw JSON the technical details keep. */
export const PREVIEW_MAX_CHARS = 12_000;

type ActionName = "rename" | "export" | "delete" | "revoke";
type LoadState = "loading" | "ready" | "error";

/** The beginning of the raw document the technical details keep, as text. */
type RawPreview = { text: string; truncated: boolean };

export function PropertiesPanel({
  resource,
  narrow = false,
  fetch: doFetch,
  onOpenApp,
  onRenamed,
  onDeleted,
  onClose,
}: {
  /** The row the properties were opened from: its owner names the title. */
  resource: DataResourceSummary;
  /** A phone draws the properties as their own screen. */
  narrow?: boolean;
  fetch?: typeof fetch;
  onOpenApp?: (instanceId: string) => void;
  onRenamed: (resourceId: string, displayName: string) => void;
  onDeleted: (resourceId: string) => void;
  onClose: () => void;
}) {
  useLocale();
  const resourceId = resource.resource_id;
  const [details, setDetails] = useState<DataResourceDetails | null>(null);
  const [state, setState] = useState<LoadState>("loading");
  const [notFound, setNotFound] = useState(false);
  const [loadToken, setLoadToken] = useState(0);
  const [notice, setNotice] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busy, setBusy] = useState<ActionName | null>(null);
  const [renaming, setRenaming] = useState(false);
  const [nameDraft, setNameDraft] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [revoking, setRevoking] = useState<DataResourceGrant | null>(null);
  const [description, setDescription] = useState<string | null | undefined>(
    undefined,
  );
  const [rawPreview, setRawPreview] = useState<RawPreview | null>(null);
  const titleRef = useRef<HTMLHeadingElement | null>(null);

  const reload = useCallback(() => setLoadToken((value) => value + 1), []);

  useEffect(() => {
    const controller = new AbortController();
    let live = true;
    // A reload after an action keeps the details already on screen; only the
    // first load has nothing to show yet.
    setState((current) => (details ? current : "loading"));
    setNotFound(false);
    void loadResourceDetails(resourceId, {
      fetch: doFetch,
      signal: controller.signal,
    })
      .then((next) => {
        if (!live) return;
        if (!next) {
          setState("error");
          return;
        }
        setDetails(next);
        setNameDraft(next.display_name ?? "");
        setState("ready");
      })
      .catch((cause: unknown) => {
        if (!live || controller.signal.aborted) return;
        if (isDataResourceNotFound(cause)) {
          setDetails(null);
          setNotFound(true);
        }
        setState("error");
      });
    return () => {
      live = false;
      controller.abort();
    };
    // The details are read to decide whether to blank the panel, not to retrigger.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doFetch, loadToken, resourceId]);

  // The description is documentation on the data itself; a missing one is not
  // an error, and a route that is not there leaves the row empty.
  useEffect(() => {
    const controller = new AbortController();
    let live = true;
    void loadResourceDescription(resourceId, {
      fetch: doFetch,
      signal: controller.signal,
    })
      .then((next) => {
        if (live) setDescription(next?.description ?? null);
      })
      .catch(() => {
        if (live) setDescription(null);
      });
    return () => {
      live = false;
      controller.abort();
    };
  }, [doFetch, resourceId]);

  // The raw JSON is the last fold of the technical details: only a viewer who
  // may read the data is shown it.
  const canRead = details?.viewer_can.read === true;
  useEffect(() => {
    if (!canRead) {
      setRawPreview(null);
      return;
    }
    const controller = new AbortController();
    let live = true;
    void loadResourceDocument(resourceId, {
      fetch: doFetch,
      signal: controller.signal,
    })
      .then((snapshot) => {
        if (!live || !snapshot) return;
        const text = JSON.stringify(snapshot.document, null, 2) ?? "";
        setRawPreview({
          text: text.slice(0, PREVIEW_MAX_CHARS),
          truncated: text.length > PREVIEW_MAX_CHARS,
        });
      })
      .catch(() => {
        if (live) setRawPreview(null);
      });
    return () => {
      live = false;
      controller.abort();
    };
  }, [canRead, doFetch, resourceId]);

  const conflict = () => {
    setNotice(
      t("This data changed while you were working. The latest details are shown."),
    );
    setActionError(null);
    reload();
  };

  const failed = () => {
    setActionError(t("The action could not be completed. Try again."));
  };

  const saveName = async () => {
    if (!details) return;
    const name = nameDraft.trim();
    if (!name) return;
    setBusy("rename");
    setActionError(null);
    setNotice(null);
    try {
      const next = await renameDataResource(
        resourceId,
        name,
        details.access_epoch,
        { fetch: doFetch },
      );
      setRenaming(false);
      if (next) {
        setDetails(next);
        onRenamed(resourceId, next.display_name ?? name);
      } else {
        reload();
      }
    } catch (cause) {
      setRenaming(false);
      if (isDataResourceConflict(cause)) conflict();
      else failed();
    } finally {
      setBusy(null);
    }
  };

  const confirmDelete = async () => {
    if (!details) return;
    setBusy("delete");
    setActionError(null);
    setNotice(null);
    try {
      // The count the person was shown losing. A connection made elsewhere in
      // the meantime makes the API refuse instead of deleting it silently.
      await deleteDataResource(
        resourceId,
        details.access_epoch,
        details.binding_count,
        { fetch: doFetch },
      );
      setDeleting(false);
      onDeleted(resourceId);
    } catch (cause) {
      setDeleting(false);
      if (isDataResourceConflict(cause)) conflict();
      else failed();
    } finally {
      setBusy(null);
    }
  };

  const confirmRevoke = async () => {
    if (!details || !revoking) return;
    setBusy("revoke");
    setActionError(null);
    setNotice(null);
    try {
      await revokeDataResourceGrant(resourceId, revoking, details.access_epoch, {
        fetch: doFetch,
      });
      setRevoking(null);
      reload();
    } catch (cause) {
      setRevoking(null);
      if (isDataResourceConflict(cause)) conflict();
      else failed();
    } finally {
      setBusy(null);
    }
  };

  const exportResource = async () => {
    setBusy("export");
    setActionError(null);
    setNotice(null);
    try {
      await downloadDataResource(resourceId, { fetch: doFetch });
    } catch {
      failed();
    } finally {
      setBusy(null);
    }
  };

  const busyNow = busy !== null;
  // The row's owner fills in the name the details answer lacks, for the same
  // kind of owner only.
  const named =
    details &&
    details.owner.display_name === null &&
    details.owner.kind === resource.owner.kind
      ? { ...details, owner: resource.owner }
      : details;
  const title = named ? resourceTitle(named) : resourceTitle(resource);
  const canRename = details?.viewer_can.manage === true;
  const canExport = details?.viewer_can.export === true;
  const canDelete = details?.viewer_can.delete === true;
  const changed = details ? shortDateLabel(details.updated_at) : null;
  const metaLine = details
    ? [
        ownerLabel(named ?? details),
        changed ? t("Updated {{value0}}", { value0: changed }) : null,
      ]
        .filter((part): part is string => part !== null)
        .join(" · ")
    : "";

  const feedback = (
    <>
      {notice ? (
        <p className="data-explorer-notice" role="status">
          {notice}
        </p>
      ) : null}
      {actionError ? (
        <p className="data-explorer-error" role="alert">
          {actionError}
        </p>
      ) : null}
    </>
  );

  const stateBlock =
    state === "loading" ? (
      <div className="data-explorer-skeleton" role="status" aria-label={t("Loading…")}>
        <div className="data-explorer-skeleton-line" />
        <div className="data-explorer-skeleton-line" />
        <div className="data-explorer-skeleton-row" />
      </div>
    ) : state === "error" ? (
      <div className="data-explorer-state" role="alert">
        <p>
          {notFound
            ? t("This data is not available.")
            : t("Could not load this data.")}
        </p>
        {notFound ? null : (
          <button type="button" className="data-explorer-action" onClick={reload}>
            {t("Retry")}
          </button>
        )}
      </div>
    ) : null;

  const renameDialog =
    details && renaming ? (
      <div className="data-explorer-dialog" role="alertdialog" aria-label={t("Rename")}>
        <h3>{t("Rename {{value0}}?", { value0: title })}</h3>
        <input
          className="data-explorer-input"
          aria-label={t("Name")}
          value={nameDraft}
          maxLength={200}
          disabled={busyNow}
          onChange={(event) => setNameDraft(event.target.value)}
        />
        <div className="data-explorer-dialog-actions">
          <button
            type="button"
            className="data-explorer-action"
            disabled={busyNow}
            onClick={() => setRenaming(false)}
          >
            {t("Cancel")}
          </button>
          <button
            type="button"
            className="data-explorer-action data-explorer-action--primary"
            disabled={busyNow || !nameDraft.trim()}
            onClick={() => void saveName()}
          >
            {busy === "rename" ? t("Renaming…") : t("Save")}
          </button>
        </div>
      </div>
    ) : null;

  const deleteDialog =
    details && deleting ? (
      <div
        className="data-explorer-dialog"
        role="alertdialog"
        aria-label={t("Delete data")}
      >
        <h3>{t("Delete {{value0}}?", { value0: title })}</h3>
        {details.connected_apps.length > 0 ? (
          <>
            <p>{t("The apps below lose access to this data.")}</p>
            <ul className="data-explorer-dialog-list">
              {details.connected_apps.map((app) => (
                <li key={app.binding_id}>
                  {app.app_display_name || t("App")}
                </li>
              ))}
            </ul>
          </>
        ) : null}
        {details.hidden_connected_apps > 0 ? (
          <p>
            {t("{{value0}} more connected apps are not shown.", {
              value0: details.hidden_connected_apps,
            })}
          </p>
        ) : null}
        <p>{t("This permanently deletes this data.")}</p>
        <div className="data-explorer-dialog-actions">
          <button
            type="button"
            className="data-explorer-action"
            disabled={busyNow}
            onClick={() => setDeleting(false)}
          >
            {t("Cancel")}
          </button>
          <button
            type="button"
            className="data-explorer-action data-explorer-action--danger"
            disabled={busyNow}
            onClick={() => void confirmDelete()}
          >
            {busy === "delete" ? t("Deleting…") : t("Delete permanently")}
          </button>
        </div>
      </div>
    ) : null;

  const revokeDialog = details && revoking ? (
    <div
      className="data-explorer-dialog"
      role="alertdialog"
      aria-label={t("Revoke access")}
    >
      <h3>
        {t("Revoke access to {{value0}}?", {
          value0: grantSubjectLabel(revoking),
        })}
      </h3>
      <p>{t("They lose access to this data immediately.")}</p>
      <div className="data-explorer-dialog-actions">
        <button
          type="button"
          className="data-explorer-action"
          disabled={busyNow}
          onClick={() => setRevoking(null)}
        >
          {t("Cancel")}
        </button>
        <button
          type="button"
          className="data-explorer-action data-explorer-action--danger"
          disabled={busyNow}
          onClick={() => void confirmRevoke()}
        >
          {busy === "revoke" ? t("Revoking…") : t("Revoke")}
        </button>
      </div>
    </div>
  ) : null;

  return (
    <aside
      className={
        narrow
          ? "data-explorer-properties data-explorer-properties--screen"
          : "data-explorer-properties"
      }
      aria-label={t("Properties")}
    >
      <div className="data-explorer-properties-bar">
        <h2 className="data-explorer-properties-title" ref={titleRef}>
          {title}
        </h2>
        <button
          type="button"
          className="data-explorer-panel-close"
          aria-label={t("Close")}
          onClick={onClose}
        >
          <X aria-hidden="true" size={18} />
        </button>
      </div>
      {metaLine ? <p className="data-explorer-properties-meta">{metaLine}</p> : null}
      {feedback}
      {stateBlock}
      {details ? (
        <>
          {canRename || canExport || canDelete ? (
            <div className="data-explorer-properties-actions">
              {canRename ? (
                <button
                  type="button"
                  className="data-explorer-action"
                  disabled={busyNow}
                  onClick={() => {
                    setNameDraft(details.display_name ?? "");
                    setNotice(null);
                    setActionError(null);
                    setRenaming(true);
                  }}
                >
                  {t("Rename")}
                </button>
              ) : null}
              {canExport ? (
                <button
                  type="button"
                  className="data-explorer-action"
                  disabled={busyNow}
                  onClick={() => void exportResource()}
                >
                  {busy === "export" ? t("Loading…") : t("Export")}
                </button>
              ) : null}
              {canDelete ? (
                <button
                  type="button"
                  className="data-explorer-action data-explorer-action--danger"
                  disabled={busyNow}
                  onClick={() => {
                    setNotice(null);
                    setActionError(null);
                    setDeleting(true);
                  }}
                >
                  {t("Delete")}
                </button>
              ) : null}
            </div>
          ) : null}

          <dl className="data-explorer-facts">
            <dt>{t("Owner")}</dt>
            <dd>{ownerLabel(named ?? details)}</dd>
            <dt>{t("Last updated")}</dt>
            <dd>{updatedLabel(details.updated_at) ?? "—"}</dd>
          </dl>

          <section className="data-explorer-section" aria-label={t("Connected apps")}>
            <h3>{t("Connected apps")}</h3>
            {details.connected_apps.length === 0 ? (
              <p className="data-explorer-muted">{t("No app connections.")}</p>
            ) : (
              <ul className="data-explorer-apps">
                {details.connected_apps.map((app) => (
                  <li key={app.binding_id} className="data-explorer-app">
                    <div className="data-explorer-app-text">
                      <span className="data-explorer-app-name">
                        {app.app_display_name || t("App")}
                      </span>
                      <span className="data-explorer-app-meta">
                        {permissionLabel(app)}
                      </span>
                    </div>
                    <button
                      type="button"
                      className="data-explorer-app-open"
                      disabled={!app.instance_id}
                      onClick={() => onOpenApp?.(app.instance_id)}
                    >
                      {t("Open")}
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {details.hidden_connected_apps > 0 ? (
              <p className="data-explorer-muted">
                {t("{{value0}} more connected apps are not shown.", {
                  value0: details.hidden_connected_apps,
                })}
              </p>
            ) : null}
          </section>

          <details className="data-explorer-technical" open>
            <summary>{t("Technical details")}</summary>
            <dl className="data-explorer-facts">
              <dt>{t("Protocol")}</dt>
              <dd>{details.protocol_ref || "—"}</dd>
              <dt>{t("Resource ID")}</dt>
              <dd>{details.resource_id}</dd>
              <dt>{t("Size")}</dt>
              <dd>{formatBytes(details.byte_size)}</dd>
              <dt>{t("Revision")}</dt>
              <dd>{details.revision ?? "—"}</dd>
              <dt>{t("Lifecycle")}</dt>
              <dd>{details.lifecycle || "—"}</dd>
              <dt>{t("Authority kind")}</dt>
              <dd>{details.authority_kind || "—"}</dd>
              <dt>{t("Description")}</dt>
              <dd>
                {description === undefined
                  ? "—"
                  : description === null
                    ? t("No description.")
                    : description}
              </dd>
            </dl>

            <section className="data-explorer-section" aria-label={t("Access grants")}>
              <h3>{t("Access grants")}</h3>
              {details.grants.items.length === 0 ? (
                <p className="data-explorer-muted">{t("No access grants.")}</p>
              ) : (
                <ul className="data-explorer-grants">
                  {details.grants.items.map((grant) => (
                    <li key={grant.grant_id} className="data-explorer-grant">
                      <div className="data-explorer-grant-text">
                        <span className="data-explorer-grant-subject">
                          {grantSubjectLabel(grant)}
                        </span>
                        <span className="data-explorer-grant-meta">
                          {permissionLabels(grant.permissions).join(" · ")}
                        </span>
                        <span className="data-explorer-grant-meta">
                          {t("Scope")}:{" "}
                          {grant.scope === "operations"
                            ? t("Operations only: {{value0}}", {
                                value0: grant.operations.join(", "),
                              })
                            : t("Whole document")}
                        </span>
                      </div>
                      {details.viewer_can.manage ? (
                        <button
                          type="button"
                          className="data-explorer-link"
                          disabled={busyNow}
                          onClick={() => setRevoking(grant)}
                        >
                          {t("Revoke")}
                        </button>
                      ) : null}
                    </li>
                  ))}
                </ul>
              )}
              {details.grants.hidden_count > 0 ? (
                <p className="data-explorer-muted">
                  {t("{{value0}} more grants are not shown.", {
                    value0: details.grants.hidden_count,
                  })}
                </p>
              ) : null}
            </section>

            {canRead && rawPreview ? (
              <details className="data-explorer-json">
                <summary>{t("Show JSON")}</summary>
                {rawPreview.truncated ? (
                  <p className="data-explorer-preview-note">
                    {t(
                      "This data is too large to show in full. The first part is shown.",
                    )}
                  </p>
                ) : null}
                <pre className="data-explorer-preview">{rawPreview.text}</pre>
              </details>
            ) : null}
          </details>

          {renameDialog}
          {deleteDialog}
          {revokeDialog}
        </>
      ) : null}
    </aside>
  );
}
