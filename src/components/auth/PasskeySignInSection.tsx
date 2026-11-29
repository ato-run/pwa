import { Fingerprint } from "lucide-react";
import { t, useLocale } from "@/i18n/locale";
import { Message } from "@/i18n/Message";
import { supportsPasskeys } from "../../auth/passkeySupport";

interface PasskeySignInSectionProps {
  busy: boolean;
  error?: string | null;
  onTrigger: () => void;
  /** Whether another sign-in method follows. False keeps the "or" separator
   *  from dangling under the only method on the screen; true by default so the
   *  hosted screen, where email always follows, is unchanged. */
  separator?: boolean;
}

export default function PasskeySignInSection({ busy, error, onTrigger, separator = true }: PasskeySignInSectionProps) {
  useLocale();
  return (
    <div className="auth-otp">
      {supportsPasskeys() ? <button type="button" className="auth-social-btn auth-social-btn--email" disabled={busy} onClick={onTrigger}>
        <Fingerprint size={16} aria-hidden="true" />{busy ? t("Waiting for passkey…") : t("Continue with passkey")}
      </button> : <p role="status"><Message message={"This browser does not support passkeys. Use email to sign in."} /></p>}
      {error && <p className="auth-error" role="alert">{error}</p>}
      {separator ? <div className="auth-or" role="separator"><span><Message message={"or"} /></span></div> : null}
    </div>
  );
}
