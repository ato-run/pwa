import { t, useLocale } from "@/i18n/locale";
import { Message } from "@/i18n/Message";
import { useCallback, useEffect, useRef, useState } from "react";
import type { AccountAuthState } from "../auth/accountTypes";
import { addPasskey } from "../auth/passkey";
import { usePasskeyRegistration } from "../auth/usePasskeyRegistration";
import { accountAuthEpoch } from "../auth/accountAuthEpoch";
import { supportsPasskeys } from "../auth/passkeySupport";
import { fetchLoginMethods, type LoginMethod } from "../api/loginMethodsClient";

interface LoginMethodsListProps {
  accountState: AccountAuthState;
  loadMethods?: () => Promise<LoginMethod[]>;
  addPasskeyImpl?: typeof addPasskey;
}

/** A user change unmounts both pending requests and registration work. */
export default function LoginMethodsList({ accountState, ...props }: LoginMethodsListProps) {
  return accountState.status === "signed_in" ? <SignedInMethods key={accountState.session.user.id} {...props} /> : null;
}

function SignedInMethods({ loadMethods = fetchLoginMethods, addPasskeyImpl = addPasskey }: Omit<LoginMethodsListProps, "accountState">) {
  useLocale();
  const [state, setState] = useState<"loading" | "loaded" | "error">("loading");
  const [methods, setMethods] = useState<LoginMethod[]>([]);
  const operation = useRef(0);
  const load = useCallback(async () => {
    const ticket = ++operation.current;
    const epoch = accountAuthEpoch();
    setState("loading");
    try {
      const list = await loadMethods();
      if (ticket !== operation.current || epoch !== accountAuthEpoch()) return;
      setMethods(list);
      setState("loaded");
    } catch {
      if (ticket === operation.current && epoch === accountAuthEpoch()) setState("error");
    }
  }, [loadMethods]);
  useEffect(() => {
    void load();
    return () => { operation.current += 1; };
  }, [load]);
  const registration = usePasskeyRegistration(() => void load(), addPasskeyImpl);

  if (state === "loading") return <div className="settings-group" role="status"><Message message={"Loading your sign-in methods…"} /></div>;
  if (state === "error") return <div className="settings-group settings-action-row">
    <p role="alert"><Message message={"Sign-in methods unavailable"} /></p>
    <button type="button" className="settings-btn" onClick={() => void load()}><Message message={"Retry"} /></button>
  </div>;

  const passkeys = methods.filter(method => method.kind === "passkey");
  const emails = methods.filter(method => method.kind === "verified_email_otp");
  return <>
    <div className="settings-group">
      <h2 className="settings-group-label"><Message message={"Passkeys"} /></h2>
      {passkeys.length === 0 && <p className="settings-empty"><Message message={"No passkeys yet."} /></p>}
      {passkeys.map(method => <div key={method.id} className="settings-action-row">
        <div className="settings-action-title">{method.name ? t("Passkey — {{value0}}", { value0: method.name }) : t("Passkey")}</div>
      </div>)}
      {registration.error && <p className="settings-action-desc error-text" role="alert">{t(registration.error)}</p>}
      <div className="settings-action-row">
        <div className="settings-action-desc"><Message message={"Sign in using your face, fingerprint, device PIN, or a security key."} /></div>
        {supportsPasskeys() ? <button type="button" className="settings-btn" disabled={registration.busy} onClick={() => void registration.create()}>
          {registration.busy ? t("Waiting for passkey…") : t("Add passkey")}
        </button> : <p><Message message={"This browser does not support passkeys."} /></p>}
      </div>
    </div>
    <div className="settings-group">
      <h2 className="settings-group-label"><Message message={"Recovery email"} /></h2>
      {emails.map(method => <div key={method.id} className="settings-action-row">
        <div>
          <div className="settings-action-title"><Message message={"{{value0}} · Verified"} values={{ value0: method.email }} /></div>
          <div className="settings-action-desc"><Message message={"Use an email code when you cannot use a passkey."} /></div>
        </div>
      </div>)}
      {emails.length === 0 && <p className="settings-empty"><Message message={"No verified recovery email."} /></p>}
    </div>
  </>;
}
