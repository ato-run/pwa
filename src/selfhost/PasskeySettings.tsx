import { useCallback, useEffect, useRef, useState } from "react";
import { addPasskey, type PasskeyResult } from "@/auth/passkey";
import { supportsPasskeys } from "@/auth/passkeySupport";
import { usePasskeyRegistration } from "@/auth/usePasskeyRegistration";
import { t, useLocale } from "@/i18n/locale";

/** The self-hosted API refuses every passkey change for a session older than five minutes. */
const REAUTHENTICATION_STATUS = 403;

/** What the Account page shows for one stored passkey. */
type StoredPasskey = {
  id: string;
  name?: string | null;
  createdAt?: string | Date | null;
};

type PasskeyList =
  | { status: "loading" }
  | { status: "unavailable" }
  | { status: "ready"; passkeys: StoredPasskey[] }
  | { status: "failed" };

/** The host's answer: only an installation with passkey sign-in manages passkeys here. */
async function passkeysEnabled(): Promise<boolean> {
  const response = await fetch("/v1/selfhost/auth", { credentials: "same-origin" });
  if (!response.ok) throw new Error("invalid_methods");
  const body = (await response.json()) as { methods?: unknown } | null;
  if (!Array.isArray(body?.methods)) throw new Error("invalid_methods");
  return body.methods.includes("passkey");
}

/** Better Auth's own list route; the client returns its result instead of throwing. */
async function fetchPasskeys(): Promise<StoredPasskey[]> {
  const { accountAuthClient } = await import("@/auth/accountAuthClient");
  const result = await accountAuthClient.passkey.listUserPasskeys();
  if (result.error) throw new Error(result.error.message || String(result.error.status));
  if (!Array.isArray(result.data)) throw new Error("invalid_passkeys");
  return result.data;
}

function labelFor(passkey: StoredPasskey, locale: string): string {
  const name = passkey.name?.trim();
  if (name) return name;
  const created = passkey.createdAt ? new Date(passkey.createdAt) : null;
  if (created && !Number.isNaN(created.getTime())) return created.toLocaleDateString(locale);
  return passkey.id;
}

/** Manage the signed-in owner's passkeys on a self-hosted installation. */
export default function PasskeySettings() {
  const locale = useLocale();
  const [list, setList] = useState<PasskeyList>({ status: "loading" });
  const [confirming, setConfirming] = useState("");
  const [removing, setRemoving] = useState("");
  const [failure, setFailure] = useState("");
  const [reauthenticate, setReauthenticate] = useState(false);
  const mounted = useRef(true);
  const loadTicket = useRef(0);

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  const load = useCallback(async () => {
    const ticket = ++loadTicket.current;
    setList({ status: "loading" });
    try {
      if (!(await passkeysEnabled())) {
        if (ticket === loadTicket.current) setList({ status: "unavailable" });
        return;
      }
      const passkeys = await fetchPasskeys();
      if (ticket === loadTicket.current) setList({ status: "ready", passkeys });
    } catch {
      if (ticket === loadTicket.current) setList({ status: "failed" });
    }
  }, []);

  useEffect(() => {
    void load();
    return () => { loadTicket.current += 1; };
  }, [load]);

  // The hook owns the registration ceremony; this wrapper only watches its
  // result for the self-hosted re-authentication refusal.
  const registration = usePasskeyRegistration(() => void load(), async (): Promise<PasskeyResult<void>> => {
    setReauthenticate(false);
    const result = await addPasskey();
    if (!result.ok && result.status === REAUTHENTICATION_STATUS && mounted.current) setReauthenticate(true);
    return result;
  });

  async function remove(passkey: StoredPasskey) {
    if (removing) return;
    setRemoving(passkey.id);
    setFailure("");
    setReauthenticate(false);
    try {
      const { accountAuthClient } = await import("@/auth/accountAuthClient");
      const result = await accountAuthClient.passkey.deletePasskey({ id: passkey.id });
      if (!mounted.current) return;
      if (result.error) {
        setConfirming("");
        if (result.error.status === REAUTHENTICATION_STATUS) setReauthenticate(true);
        else setFailure(result.error.message || String(result.error.status));
        return;
      }
      setConfirming("");
      await load();
    } catch (cause) {
      if (mounted.current) setFailure(cause instanceof Error ? cause.message : String(cause));
    } finally {
      if (mounted.current) setRemoving("");
    }
  }

  if (list.status === "loading" || list.status === "unavailable") return null;
  if (list.status === "failed") return <p role="alert">{t("Could not load your data.")}</p>;

  // The settings card and row classes are the shared ones: the same rows
  // LoginMethodsList draws for passkeys on the hosted screens.
  return <section className="settings-group">
    <h2 className="settings-group-label">{t("Passkeys")}</h2>
    {/* Signing out lives in the account menu and Settings → Account; the
        reminder stays here because a stale session is why this failed. */}
    {reauthenticate && <p className="settings-action-row" role="alert">{t("For your security, sign in again before changing passkeys.")}</p>}
    {failure && <p className="settings-action-row" role="alert">{failure}</p>}
    {list.passkeys.length === 0
      ? <p className="settings-action-row">{t("No passkeys yet.")}</p>
      : list.passkeys.map(passkey => <div key={passkey.id} className="settings-action-row">
        <div className="settings-action-title">{labelFor(passkey, locale)}</div>
        <div className="section-actions">
          {confirming === passkey.id ? <>
            <button type="button" disabled={removing === passkey.id} onClick={() => void remove(passkey)}>{t("Remove passkey")}</button>
            <button type="button" disabled={removing === passkey.id} onClick={() => setConfirming("")}>{t("Cancel")}</button>
          </> : <button type="button" disabled={Boolean(removing)} onClick={() => setConfirming(passkey.id)}>{t("Remove")}</button>}
        </div>
      </div>)}
    {registration.error && !reauthenticate ? <p className="settings-action-row" role="alert">{t(registration.error)}</p> : null}
    <div className="settings-action-row">
      {supportsPasskeys()
        ? <button type="button" disabled={registration.busy} onClick={() => void registration.create()}>
            {registration.busy ? t("Waiting for passkey…") : t("Add passkey")}
          </button>
        : <p>{t("This browser does not support passkeys.")}</p>}
    </div>
  </section>;
}
