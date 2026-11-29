import { t, useLocale } from "@/i18n/locale";
import { Message } from "@/i18n/Message";
import { ConsentAccountEyebrow, ConsentBrand } from "./ConsentBrand";
import { useEffect, useState } from "react";
import {
  decideConsent,
  getConsentRequest,
  ManagementOAuthError,
  permissionLabels,
  type ConsentRequest,
  type ManagementScope,
} from "../api/managementOAuthClient";
import {
  getMcpPermission,
  listMcpPermissions,
  permissionEdit,
  type McpPermission,
  type McpPermissionLevel,
  type McpPermissionSummary,
  type PermissionEdit,
} from "../api/mcpPermissionsClient";
import McpPermissionEditor, { mcpLevelLabel } from "./McpPermissionEditor";
import { useUnsavedSettings } from "./settings/useUnsavedSettings";
import { permissionDelta } from "./settings/permissionModel";
import { McpPermissionList } from "./McpPermissionsPage";
import "./ManagementOAuthConsent.css";

export default function ManagementOAuthConsent({
  navigate,
}: {
  navigate: (path: string) => void;
}) {
  useLocale();
  const id =
    new URLSearchParams(window.location.search).get("request_id") ?? "";
  const [request, setRequest] = useState<ConsentRequest | null>(null);
  const [selected, setSelected] = useState<ManagementScope[]>([]);
  const [instances, setInstances] = useState<McpPermissionSummary[]>([]);
  const [drafts, setDrafts] = useState<Record<string, PermissionEdit>>({});
  const [editor, setEditor] = useState<McpPermission | null>(null);
  const [level, setLevel] = useState<McpPermissionLevel>("no");
  const [draftSources, setDraftSources] = useState<
    Record<string, McpPermission>
  >({});
  const [showAll, setShowAll] = useState(false);
  const [error, setError] = useState("");
  const [conflict, setConflict] = useState(false);
  const [busy, setBusy] = useState(false);
  const [loadingEditor, setLoadingEditor] = useState(false);
  const [reload, setReload] = useState(0);
  const guard = useUnsavedSettings(
    Object.keys(drafts).length > 0 ||
      (!!editor && level !== editor.access_level),
    busy,
  );
  useEffect(() => {
    let active = true;
    if (window.top !== window.self || !id) {
      setError(
        t("This connection link is unavailable. Open a new link from your AI in a browser."),
      );
      return;
    }
    setRequest(null);
    setConflict(false);
    setError("");
    setEditor(null);
    setDrafts({});
    setDraftSources({});
    void Promise.all([getConsentRequest(id), listMcpPermissions()])
      .then(([value, permissions]) => {
        if (!active) return;
        setRequest(value);
        setInstances(permissions.instances);
        // Destructive and public actions stay off until the owner selects them.
        setSelected(value.scopes.filter((s) => s !== "apps:delete" && s !== "apps:publish"));
      })
      .catch((err: unknown) => {
        if (!active) return;
        if (err instanceof ManagementOAuthError && err.status === 401)
          navigate(
            `/sign-in?next=${encodeURIComponent(`/oauth/authorize?request_id=${encodeURIComponent(id)}`)}`,
          );
        else
          setError(
            t("Couldn’t load this connection request. Try again, or get a new link from your AI."),
          );
      });
    return () => {
      active = false;
    };
  }, [id, navigate, reload]);
  async function openEditor(instanceId: string) {
    setLoadingEditor(true);
    setError("");
    try {
      const value = await getMcpPermission(instanceId);
      const draft = drafts[instanceId];
      if (
        draft &&
        (draft.expected_version !== value.version ||
          draft.expected_catalog_ref !== value.catalog_ref)
      ) {
        setError(
          t("This app or its permissions changed elsewhere. Review the latest settings."),
        );
        setDrafts((current) => {
          const next = { ...current };
          delete next[instanceId];
          return next;
        });
        setLevel(value.access_level);
      } else setLevel(draft?.access_level ?? value.access_level);
      setEditor(value);
    } catch {
      setError(t("Couldn’t load this app’s permissions. Please try again."));
    } finally {
      setLoadingEditor(false);
    }
  }
  function keepDraft() {
    if (!editor) return;
    setDraftSources((current) => ({
      ...current,
      [editor.instance_id]: editor,
    }));
    setDrafts((current) => {
      const next = { ...current };
      if (level === editor.access_level) delete next[editor.instance_id];
      else next[editor.instance_id] = permissionEdit(editor, level);
      return next;
    });
    setInstances((current) =>
      current.map((i) => (i.instance_id === editor.instance_id ? editor : i)),
    );
    setEditor(null);
    setShowAll(false);
  }
  async function decide(approve: boolean) {
    if (!request || busy || (approve && conflict)) return;
    setBusy(true);
    setError("");
    try {
      const result = await decideConsent(
        id,
        approve,
        selected,
        request.csrf_token,
        approve ? Object.values(drafts) : [],
      );
      const callback = new URL(result.redirect_url);
      if (callback.origin !== request.redirect_origin)
        throw new Error("Invalid callback");
      guard.dismiss();
      setDrafts({});
      window.location.assign(callback.toString());
    } catch (err) {
      setConflict(err instanceof ManagementOAuthError && err.status === 409);
      setError(
        err instanceof ManagementOAuthError && err.status === 409
          ? t("Permissions or the connection request changed. Reload and review before connecting.")
          : t("Couldn’t complete the connection. Try again, or get a new link from your AI."),
      );
      setBusy(false);
    }
  }
  const preview = instances.map((i) => ({
    ...i,
    access_level: drafts[i.instance_id]?.access_level ?? i.access_level,
  }));
  return (
    <main className="mcp-consent">
      <section
        className={`mcp-consent-card ${editor ? "mcp-consent-card--editor" : ""}`}
        aria-labelledby="mcp-consent-title"
      >
        <ConsentBrand />
        <h1 id="mcp-consent-title">
          {editor
            ? t("Permissions for {{value0}}", { value0: editor.title })
            : request
              ? t("Connect {{value0}}", { value0: request.client_name })
              : t("Connect an AI")}
        </h1>
        {error && (
          <div className="settings-error" role="alert">
            <div>
              <p>{t(error)}</p>
              <button
                className="settings-link"
                disabled={busy}
                onClick={() => setReload((r) => r + 1)}
              ><Message message={"Reload and review"} /></button>
            </div>
          </div>
        )}
        {!request && !error && <p role="status"><Message message={"Loading connection request…"} /></p>}
        {editor ? (
          <>
            <p className="settings-description"><Message message={"These changes are a draft. They’ll be saved only when you confirm the connection."} /></p>
            <McpPermissionEditor
              permission={editor}
              value={level}
              onChange={setLevel}
            />
            <div className="mcp-permission-actions">
              <button
                className="settings-button"
                onClick={() => setEditor(null)}
              ><Message message={"Cancel edit"} /></button>
              <button
                className="settings-button settings-button--primary"
                onClick={keepDraft}
              ><Message message={"Keep draft and return"} /></button>
            </div>
          </>
        ) : (
          request && (
            <>
              <div className="consent-account">
                <ConsentAccountEyebrow />
                <strong>{request.account_email}</strong>
              </div>
              <p><Message message={"{{value0}} will use this account within the connection permissions below and your shared app permissions."} values={{ value0: request.client_name }} /></p>
              <fieldset className="consent-scopes" disabled={busy}>
                <legend><Message message={"Connection permissions"} /></legend>
                {request.scopes.map((scope) => (
                  <label key={scope}>
                    <input
                      type="checkbox"
                      checked={selected.includes(scope)}
                      onChange={(e) =>
                        setSelected((current) =>
                          e.target.checked
                            ? [...current, scope]
                            : current.filter((s) => s !== scope),
                        )
                      }
                    />
                    <span>{Object.prototype.hasOwnProperty.call(permissionLabels, scope) ? t(permissionLabels[scope]) : scope}</span>
                  </label>
                ))}
              </fieldset>
              <section className="consent-app-summary">
                <h2><Message message={"Shared app permissions"} /></h2>
                <p><Message message={"{{value0}} of {{value1}} apps allow access. These permissions apply to all AI connected to your account, now and in the future."} values={{ value0: preview.filter((i) => i.access_level !== "no").length, value1: preview.length }} /></p>
                <p className="settings-description"><Message message={"You can connect now and set each app’s permissions when you need it."} /></p>
                <button
                  className="settings-link"
                  disabled={busy || loadingEditor}
                  aria-expanded={showAll}
                  onClick={() => setShowAll((v) => !v)}
                >
                  {showAll ? t("Hide app permissions") : t("Review app permissions")}
                </button>
                {showAll && (
                  <fieldset
                    className="consent-app-list"
                    disabled={busy || loadingEditor}
                  >
                    <McpPermissionList
                      instances={preview}
                      onOpen={(i) => void openEditor(i)}
                    />
                  </fieldset>
                )}
                {loadingEditor && <p role="status"><Message message={"Loading app permissions…"} /></p>}
              </section>
              {Object.keys(drafts).length > 0 && (
                <section
                  className="consent-drafts"
                  aria-label={t("Pending shared permission changes")}
                >
                  <h2><Message message={"Changes saved when you connect"} /></h2>
                  {Object.entries(drafts).map(([appId, draft]) => {
                    const source = draftSources[appId];
                    const delta = source
                      ? permissionDelta(source, draft.access_level)
                      : null;
                    return (
                      <div key={appId}>
                        <strong>
                          {source?.title ??
                            instances.find((i) => i.instance_id === appId)
                              ?.title}
                        </strong>
                        <p>
                          {source
                            ? mcpLevelLabel(source.access_level, source)
                            : t("Current")}{" "}
                          → {mcpLevelLabel(draft.access_level, source)}
                        </p>
                        {delta && (
                          <>
                            <p><Message message={"Adding: {{value0}}"} values={{ value0: delta.added.map((i) => i.title).join(", ") ||
                                t("None") }} /></p>
                            <p><Message message={"Removing: {{value0}}"} values={{ value0: delta.removed.map((i) => i.title).join(", ") ||
                                t("None") }} /></p>
                          </>
                        )}
                      </div>
                    );
                  })}
                  <p><Message message={"These changes also affect other connected AI."} /></p>
                </section>
              )}
              <p className="mcp-consent-note"><Message message={"The client supplies its name. Check the return address: {{value0}}"} values={{ value0: <strong>{request.redirect_origin}</strong> }} /></p>
              <p className="mcp-consent-note"><Message message={"Manage or disconnect it later in Settings → Connected AI."} /></p>
              <div className="mcp-permission-actions">
                <button
                  className="settings-button"
                  disabled={busy || loadingEditor}
                  onClick={() => void decide(false)}
                ><Message message={"Cancel"} /></button>
                <button
                  className="settings-button settings-button--primary"
                  disabled={
                    busy || loadingEditor || conflict || selected.length === 0
                  }
                  onClick={() => void decide(true)}
                >
                  {busy
                    ? t("Connecting…")
                    : Object.keys(drafts).length
                      ? t("Save changes and connect")
                      : t("Connect")}
                </button>
              </div>
            </>
          )
        )}
        {guard.dialog}
      </section>
    </main>
  );
}
