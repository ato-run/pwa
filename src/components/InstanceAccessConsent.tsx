import { t, useLocale } from "@/i18n/locale";
import { Message } from "@/i18n/Message";
import { ConsentAccountEyebrow, ConsentBrand } from "./ConsentBrand";
import { useEffect, useState } from "react";
import {
  decideAccessRequest,
  getAccessRequest,
  type AccessRequest,
  type McpPermissionLevel,
} from "../api/mcpPermissionsClient";
import { ManagementOAuthError } from "../api/managementOAuthClient";
import McpPermissionEditor, { mcpLevelLabel } from "./McpPermissionEditor";
import "./ManagementOAuthConsent.css";
import { useUnsavedSettings } from "./settings/useUnsavedSettings";
export default function InstanceAccessConsent({
  navigate,
}: {
  navigate: (path: string) => void;
}) {
  useLocale();
  const id =
    new URLSearchParams(window.location.search).get("request_id") ?? "";
  const [request, setRequest] = useState<AccessRequest | null>(null);
  const [level, setLevel] = useState<McpPermissionLevel>("no");
  const [conflict, setConflict] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [reload, setReload] = useState(0);
  const guard = useUnsavedSettings(
    request?.status === "pending" &&
      !!request.permission &&
      level !== request.permission.access_level,
    busy,
  );
  useEffect(() => {
    let active = true;
    if (!id || window.top !== window.self) {
      setError(
        t("This link is unavailable. Open a new link from your chat in a browser."),
      );
      return;
    }
    setError("");
    setRequest(null);
    setConflict(false);
    void getAccessRequest(id)
      .then((v) => {
        if (active) {
          setRequest(v);
          setLevel(v.permission?.access_level ?? "no");
        }
      })
      .catch((e) => {
        if (!active) return;
        if (e instanceof ManagementOAuthError && e.status === 401)
          navigate(
            `/sign-in?next=${encodeURIComponent(`/instance-consent?request_id=${encodeURIComponent(id)}`)}`,
          );
        else
          setError(
            t("Couldn’t load this request. Try again or ask your AI for a new link."),
          );
      });
    return () => {
      active = false;
    };
  }, [id, navigate, reload]);
  async function decide(approve: boolean) {
    if (!request || busy || (approve && conflict)) return;
    setBusy(true);
    setError("");
    try {
      const result = await decideAccessRequest(request, approve, level);
      guard.dismiss();
      setRequest({ ...request, status: result.status });
    } catch (e) {
      setConflict(e instanceof ManagementOAuthError && e.status === 409);
      setError(
        e instanceof ManagementOAuthError && e.status === 409
          ? t("The app or its permissions changed. Reload and review before saving.")
          : t("Couldn’t save. Check the request hasn’t expired and try again."),
      );
    } finally {
      setBusy(false);
    }
  }
  const enough = (request?.capabilities ?? []).every((c) =>
    c === "saved_data.read"
      ? level !== "no"
      : c === "operations.observe"
        ? level === "full"
        : level === "write" || level === "full",
  );
  const required = request?.capabilities?.includes("operations.observe")
    ? "full"
    : request?.capabilities?.includes("operations.invoke")
      ? "write"
      : "read";
  return (
    <main className="mcp-consent">
      <section className="mcp-consent-card mcp-consent-card--editor">
        <ConsentBrand />
        <h1>
          {request?.permission
            ? t("Permissions for {{value0}}", { value0: request.permission.title })
            : t("App permissions")}
        </h1>
        {error && (
          <div className="settings-error" role="alert">
            <div>
              <p>{t(error)}</p>
              {id && (
                <button
                  className="settings-link"
                  disabled={busy}
                  onClick={() => setReload((r) => r + 1)}
                ><Message message={"Reload and review"} /></button>
              )}
            </div>
          </div>
        )}
        {!request && !error && <p role="status"><Message message={"Loading request…"} /></p>}
        {request?.status === "approved" && (
          <div role="status">
            <h2><Message message={"Permissions saved"} /></h2>
            <p><Message message={"Return to your chat and ask the AI to continue. This approval hasn’t run an operation or changed app data."} /></p>
            <p><Message message={"The latest shared permissions are checked when the AI acts."} /></p>
          </div>
        )}
        {request?.status === "denied" && (
          <p role="status"><Message message={"Request cancelled. Shared app permissions were not changed."} /></p>
        )}
        {request?.status === "expired" && (
          <p role="status"><Message message={"This request has expired. Ask your AI for a new link."} /></p>
        )}
        {request?.status === "pending" && !request.permission && (
          <p role="alert"><Message message={"This app is unavailable. Ask your AI for a new request."} /></p>
        )}
        {request?.status === "pending" && request.permission && (
          <>
            <div className="consent-account">
              <ConsentAccountEyebrow />
              <strong>{request.account_email}</strong>
            </div>
            <p><Message message={"{{value0}} is requesting access to {{value1}}."} values={{ value0: <strong>{request.client_name || t("Your connected AI")}</strong>, value1: request.capabilities
                ?.map((c) =>
                  c === "saved_data.read"
                    ? "saved app data"
                    : c === "operations.observe"
                      ? "read-only app operations"
                      : "change operations",
                )
                .join(" and ") }} /></p>
            <McpPermissionEditor
              permission={request.permission}
              value={level}
              onChange={setLevel}
              disabled={busy || conflict}
            />
            {!enough && (
              <div className="consent-required" role="status">
                <strong><Message message={"The selected permission doesn’t cover this request."} /></strong>
                <p><Message message={"Required: {{value0}}.{{value1}}"} values={{ value0: mcpLevelLabel(required), value1: required === "full" &&
                    t(" Read-only operations such as search require All operations, which also allows this app’s change operations. Review the full list before continuing.") }} /></p>
                <button
                  className="settings-button"
                  disabled={busy}
                  onClick={() => setLevel(required)}
                ><Message message={"Select required permission"} /></button>
                <p><Message message={"You can cancel if you don’t want to allow this access."} /></p>
              </div>
            )}
            <div className="mcp-permission-actions">
              <button
                className="settings-button"
                disabled={busy}
                onClick={() => void decide(false)}
              ><Message message={"Cancel"} /></button>
              <button
                className="settings-button settings-button--primary"
                disabled={busy || conflict || !enough}
                onClick={() => void decide(true)}
              >
                {busy ? t("Saving…") : t("Save and continue")}
              </button>
            </div>
          </>
        )}
        {guard.dialog}
      </section>
    </main>
  );
}
