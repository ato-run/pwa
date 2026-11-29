import { t, useLocale } from "@/i18n/locale";
import { Message } from "@/i18n/Message";
import { usePasskeyRegistration } from "../auth/usePasskeyRegistration";
import { supportsPasskeys } from "../auth/passkeySupport";

export default function PasskeyEnrollment({ onCreated, onSkip }: {
  onCreated: () => void;
  onSkip: () => void;
}) {
  useLocale();
  const registration = usePasskeyRegistration(onCreated);
  const supported = supportsPasskeys();
  return (
    <div className="auth-otp">
      <h1 className="auth-title"><Message message={"Make your next sign-in easier"} /></h1>
      <p><Message message={"Create a passkey to sign in with your face, fingerprint, device PIN, or a security key."} /></p>
      {supported ? (
        <button type="button" className="auth-social-btn auth-social-btn--email" disabled={registration.busy} onClick={() => void registration.create()}>
          {registration.busy ? t("Waiting for passkey…") : t("Create passkey")}
        </button>
      ) : <p role="status"><Message message={"This browser cannot create a passkey. You can keep signing in with email."} /></p>}
      {registration.error && <p className="auth-error" role="alert">{t(registration.error)}</p>}
      <button type="button" className="auth-link-btn" onClick={() => { registration.cancel(); onSkip(); }}><Message message={"Not now"} /></button>
    </div>
  );
}
