import { t, useLocale, getLocale } from "@/i18n/locale";
import { Message } from "@/i18n/Message";
import { useCallback, useEffect, useState } from "react";
import type { AccountAuthState } from "../auth/accountTypes";
import {
  fetchAccountSessions,
  revokeAccountSession,
  type AccountSessionEntry,
} from "../api/accountSessionsClient";

function kindLabel(entry: AccountSessionEntry): string {
  if (entry.kind === "desktop") return entry.deviceName ? t("Ato Desktop — {{value0}}", { value0: entry.deviceName }) : t("Ato Desktop");
  if (entry.kind === "cli") return entry.deviceName ? t("Ato CLI — {{value0}}", { value0: entry.deviceName }) : t("Ato CLI");
  return entry.deviceName ?? t("Browser session");
}

function formatApprox(iso: string): string {
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return t("unknown");
  return new Date(ms).toLocaleString(getLocale(), {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

interface AccountSessionsListProps {
  accountState: AccountAuthState;
  /** Injectable for tests. */
  loadSessions?: () => Promise<AccountSessionEntry[]>;
  revoke?: (kind: AccountSessionEntry["kind"], id: string) => Promise<boolean>;
}

type ListState = "loading" | "loaded" | "error";

/**
 * Settings-page session list — ato-api#265's unified `AccountSession` view
 * (browser sessions + CLI/Desktop device credentials, merged into one list).
 *
 * Safety UX for revoke (documented per the lane spec's explicit ask to use
 * judgment here): the CURRENT session/device (`is_current`) never gets a
 * revoke button at all — the safest option, since revoking the very session
 * rendering the page would lock the user out of the tab they're using. Every
 * OTHER row requires a two-step "Sign out" → "Confirm sign out" tap before
 * anything is revoked, since misclicking a *different* device's revoke (e.g.
 * an active Desktop session) is an easy, disruptive mistake.
 */
export default function AccountSessionsList({
  accountState,
  loadSessions = fetchAccountSessions,
  revoke = revokeAccountSession,
}: AccountSessionsListProps) {
  useLocale();
  const [state, setState] = useState<ListState>("loading");
  const [sessions, setSessions] = useState<AccountSessionEntry[]>([]);
  const [confirmingKey, setConfirmingKey] = useState<string | null>(null);
  const [revokingKey, setRevokingKey] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [confirmingAll, setConfirmingAll] = useState(false);
  const [revokingAll, setRevokingAll] = useState(false);

  const load = useCallback(async () => {
    setState("loading");
    try {
      const list = await loadSessions();
      setSessions(list);
      setState("loaded");
    } catch {
      setState("error");
    }
  }, [loadSessions]);

  useEffect(() => {
    if (accountState.status !== "signed_in") return;
    void load();
    // Reload whenever the signed-in identity itself changes, not on every
    // accountState reference change (e.g. an unrelated re-render).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accountState.status === "signed_in" ? accountState.session.user.id : null]);

  if (accountState.status !== "signed_in") return null;

  const handleRevoke = async (entry: AccountSessionEntry) => {
    const key = `${entry.kind}:${entry.id}`;
    setActionError(null);
    setRevokingKey(key);
    try {
      const ok = await revoke(entry.kind, entry.id);
      if (ok) {
        setSessions((prev) => prev.filter((s) => `${s.kind}:${s.id}` !== key));
      } else {
        setActionError(t("That session was already signed out."));
        void load();
      }
    } catch {
      setActionError(t("Could not sign out that session. Try again."));
    } finally {
      setRevokingKey(null);
      setConfirmingKey(null);
    }
  };

  // Never revokes the current session — same safety rule as the per-row
  // action above (see the doc comment). Signing out of THIS device, if
  // wanted, stays a separate, deliberate action via the account Sign out
  // button elsewhere in Settings.
  const otherSessions = sessions.filter((s) => !s.isCurrent);
  const handleRevokeAll = async () => {
    setActionError(null);
    setRevokingAll(true);
    try {
      const results = await Promise.all(
        otherSessions.map((entry) => revoke(entry.kind, entry.id).catch(() => false)),
      );
      const revokedKeys = new Set(
        otherSessions
          .filter((_, i) => results[i])
          .map((entry) => `${entry.kind}:${entry.id}`),
      );
      setSessions((prev) => prev.filter((s) => !revokedKeys.has(`${s.kind}:${s.id}`)));
      if (revokedKeys.size < otherSessions.length) {
        setActionError(t("Some devices could not be signed out. Try again."));
      }
    } finally {
      setRevokingAll(false);
      setConfirmingAll(false);
    }
  };

  return (
    <div className="settings-group">
      <h2 className="settings-group-label"><Message message={"Signed-in devices"} /></h2>

      {state === "loading" ? (
        <div className="settings-action-desc settings-action-desc--pad" role="status"><Message message={"Loading your sessions…"} /></div>
      ) : state === "error" ? (
        <div className="settings-action-row">
          <div>
            <div className="settings-action-title" role="alert"><Message message={"Sessions unavailable"} /></div>
            <div className="settings-action-desc"><Message message={"Could not load your sign-in sessions."} /></div>
          </div>
          <button type="button" className="settings-btn" onClick={() => void load()}><Message message={"Retry"} /></button>
        </div>
      ) : sessions.length === 0 ? (
        <div className="settings-action-desc settings-action-desc--pad"><Message message={"No active sessions."} /></div>
      ) : (
        <>
          {actionError ? (
            <div className="settings-action-desc settings-action-desc--pad error-text">
              {actionError}
            </div>
          ) : null}
          {sessions.map((entry) => {
            const key = `${entry.kind}:${entry.id}`;
            const isConfirming = confirmingKey === key;
            const isRevoking = revokingKey === key;
            return (
              <div key={key} className="settings-action-row">
                <div>
                  <div className="settings-action-title">
                    {kindLabel(entry)}
                    {entry.isCurrent ? <span className="settings-tag"><Message message={"This device"} /></span> : null}
                  </div>
                  <div className="settings-action-desc">
                    {entry.ipAddress ? `${entry.ipAddress} · ` : ""}
                    <Message message={"Signed in "} />{formatApprox(entry.createdAt)}
                    <br />
                    <Message message={"Last active around "} />{formatApprox(entry.updatedAt)}
                  </div>
                </div>
                {entry.isCurrent ? (
                  <span className="settings-val"><Message message={"Current session"} /></span>
                ) : isConfirming ? (
                  <div className="settings-confirm-row">
                    <button
                      type="button"
                      className="settings-btn settings-btn--danger"
                      disabled={isRevoking}
                      onClick={() => void handleRevoke(entry)}
                    >
                      {isRevoking ? t("Signing out…") : t("Confirm sign out")}
                    </button>
                    <button
                      type="button"
                      className="settings-btn"
                      disabled={isRevoking}
                      onClick={() => setConfirmingKey(null)}
                    ><Message message={"Cancel"} /></button>
                  </div>
                ) : (
                  <button
                    type="button"
                    className="settings-btn settings-btn--danger"
                    onClick={() => setConfirmingKey(key)}
                  ><Message message={"Sign out"} /></button>
                )}
              </div>
            );
          })}
          {otherSessions.length > 0 ? (
            <div className="settings-action-row">
              <div>
                <div className="settings-action-title"><Message message={"Sign out from all other devices"} /></div>
                <div className="settings-action-desc"><Message message={"Signs out every device above except this one."} /></div>
              </div>
              {confirmingAll ? (
                <div className="settings-confirm-row">
                  <button
                    type="button"
                    className="settings-btn settings-btn--danger"
                    disabled={revokingAll}
                    onClick={() => void handleRevokeAll()}
                  >
                    {revokingAll ? t("Signing out…") : t("Confirm sign out all")}
                  </button>
                  <button
                    type="button"
                    className="settings-btn"
                    disabled={revokingAll}
                    onClick={() => setConfirmingAll(false)}
                  ><Message message={"Cancel"} /></button>
                </div>
              ) : (
                <button
                  type="button"
                  className="settings-btn settings-btn--danger"
                  onClick={() => setConfirmingAll(true)}
                ><Message message={"Sign out all"} /></button>
              )}
            </div>
          ) : null}
        </>
      )}
    </div>
  );
}
