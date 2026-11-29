import { useExtensions } from "@/app/extensions/registry";
import { t, useLocale, getLocale } from "@/i18n/locale";
import { Message } from "@/i18n/Message";
import { useState } from "react";
import { Plug, ArrowLeft } from "lucide-react";
import {
  listMcpConnections,
  revokeMcpConnection,
  permissionLabels,
  type McpConnection,
} from "../api/managementOAuthClient";
import {
  AsyncSection,
  ConfirmDialog,
  SettingStatusRow,
  SettingsSection,
  useSettingsResource,
} from "./settings/SettingsUI";
function connectionStatus(c: McpConnection) {
  return c.revoked_at !== null
    ? "Disconnected"
    : c.expires_at <= Date.now() / 1000
      ? "Expired"
      : "Connected";
}
export default function ConnectedMcpApps({
  navigate,
}: {
  navigate?: (path: string) => void;
}) {
  useLocale();
  // The deployment the connection belongs to: ato.run on the hosted product,
  // the installation's own name on a self-hosted one.
  const siteName = useExtensions().labels.siteName;
  const resource = useSettingsResource(listMcpConnections);
  const [extra, setExtra] = useState<McpConnection[]>([]);
  const [cursor, setCursor] = useState<string | null | undefined>(undefined);
  const [selected, setSelected] = useState<McpConnection | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function revoke() {
    if (!selected) return;
    setBusy(true);
    setError("");
    try {
      await revokeMcpConnection(selected.id);
      setConfirming(false);
      setSelected(null);
      setExtra([]);
      setCursor(undefined);
      resource.retry();
    } catch {
      setError(t("Couldn’t disconnect this AI. Please try again."));
    } finally {
      setBusy(false);
    }
  }
  async function more(next: string) {
    setBusy(true);
    setError("");
    try {
      const page = await listMcpConnections(next);
      setExtra((v) => [...v, ...page.connections]);
      setCursor(page.next_cursor ?? null);
    } catch {
      setError(t("Couldn’t load more connections. Try again."));
    } finally {
      setBusy(false);
    }
  }
  return (
    <SettingsSection
      title={t("AI connections")}
      description={t("App permissions are shared across these connections. Each AI can use your apps within those permissions and its connection permissions.")}
    >
      {navigate && (
        <button
          className="settings-link"
          onClick={() => navigate("/settings/permissions")}
        ><Message message={"Manage app permissions →"} /></button>
      )}
      <AsyncSection {...resource} label={t("connected AI")}>
        {(page) => {
          const items = [...page.connections, ...extra];
          const next = cursor === undefined ? page.next_cursor : cursor;
          return selected ? (
            <div className="settings-connection-detail">
              <button
                className="settings-back"
                disabled={busy}
                onClick={() => {
                  setSelected(null);
                  setError("");
                }}
              >
                <ArrowLeft size={15} aria-hidden />
                <Message message={"All connected AI"} /></button>
              <h3>{selected.client_name}</h3>
              <SettingStatusRow label={t("Status")}>
                {t(connectionStatus(selected))}
              </SettingStatusRow>
              <SettingStatusRow label={t("Connected")}>
                {new Date(selected.created_at * 1000).toLocaleDateString(getLocale())}
              </SettingStatusRow>
              <h4><Message message={"Connection permissions"} /></h4>
              <ul className="settings-permission-scope">
                {selected.scopes.map((s) => (
                  <li key={s}>{Object.prototype.hasOwnProperty.call(permissionLabels, s) ? t(permissionLabels[s]) : s}</li>
                ))}
              </ul>
              <SettingStatusRow label={t("App access")}><Message message={"Uses your shared app permissions"} /></SettingStatusRow>
              {connectionStatus(selected) === "Connected" && (
                <button
                  className="settings-button settings-button--danger"
                  disabled={busy}
                  onClick={() => {
                    setConfirming(true);
                    setError("");
                  }}
                ><Message message={"Disconnect {{value0}}"} values={{ value0: selected.client_name }} /></button>
              )}
            </div>
          ) : (
            <>
              {items.length === 0 && (
                <div className="settings-empty">
                  <strong><Message message={"No AI connected yet."} /></strong>
                  <p><Message message={"Start a connection from ChatGPT, Codex or another supported AI. Return here to manage its access."} /></p>
                </div>
              )}
              {items.map((c) => (
                <div className="settings-connection-row" key={c.id}>
                  <span className="settings-service-icon" aria-hidden>
                    <Plug size={20} />
                  </span>
                  <div>
                    <strong>{c.client_name}</strong>
                    <p>
                      {t(connectionStatus(c))} ·{" "}
                      {new Date(c.created_at * 1000).toLocaleDateString(getLocale())}
                    </p>
                  </div>
                  <button
                    className="settings-button"
                    aria-label={t("Manage {{value0}}", { value0: c.client_name })}
                    onClick={() => {
                      setSelected(c);
                      setError("");
                    }}
                  ><Message message={"Manage"} /></button>
                </div>
              ))}
              {next && (
                <button
                  className="settings-button"
                  disabled={busy}
                  onClick={() => void more(next)}
                >
                  {busy ? t("Loading…") : t("Load more connections")}
                </button>
              )}
            </>
          );
        }}
      </AsyncSection>
      {error && !confirming && (
        <p className="settings-error" role="alert">
          {t(error)}
        </p>
      )}
      {confirming && selected && (
        <ConfirmDialog
          title={t("Disconnect {{value0}}?", { value0: selected.client_name })}
          onCancel={() => setConfirming(false)}
          onConfirm={() => void revoke()}
          busy={busy}
        >
          <p><Message message={"This connection will no longer be able to access {{value0}}."} values={{ value0: siteName }} /></p>
          <p><Message message={"Your app permissions will not change. If you reconnect this AI later, those shared permissions will apply again."} /></p>
          {error && (
            <p className="settings-error" role="alert">
              {t(error)}
            </p>
          )}
        </ConfirmDialog>
      )}
    </SettingsSection>
  );
}
