import { useEffect, useRef, useState } from "react";
import { t, useLocale } from "@/i18n/locale";
import { useBranding } from "@/app/extensions/registry";
import AuthFrame from "@/components/auth/AuthFrame";
import { brandingSignInHeading } from "./branding";

/** The shape "pair" mints: 32 random bytes, base64url without padding. */
const PAIRING_CODE = /^[A-Za-z0-9_-]{43}$/;

/**
 * The page a pairing link opens. The code arrives in the fragment so it never
 * reaches the host's access log; it is moved into memory and the fragment is
 * rewritten away before any request runs.
 */
export default function PairPage() {
  useLocale();
  const branding = useBranding();
  const [code, setCode] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const captured = useRef(false);
  const inFlight = useRef(false);

  useEffect(() => {
    if (captured.current) return;
    captured.current = true;
    const value = window.location.hash.replace(/^#/, "");
    window.history.replaceState(null, "", "/pair");
    setCode(value);
  }, []);

  async function signIn() {
    if (!code || busy || inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/v1/selfhost/auth/pairing", {
        method: "POST",
        credentials: "same-origin",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ code }),
      });
      if (response.ok) {
        window.location.assign("/");
        return;
      }
      setError(response.status === 401
        ? t("This pairing link is invalid, expired or already used. Run pair on the host again.")
        : response.status === 429
          ? t("Too many requests. Try again shortly.")
          : t("Could not complete sign-in. Try again."));
    } catch {
      setError(t("Could not complete sign-in. Try again."));
    }
    inFlight.current = false;
    setBusy(false);
  }

  const valid = code !== null && PAIRING_CODE.test(code);

  return <AuthFrame wordmark="Ato" languageSelect={false} heading={brandingSignInHeading(branding)}>
    {code !== null && !valid ? <p className="auth-error" role="alert">{t("This pairing link is invalid, expired or already used. Run pair on the host again.")}</p> : null}
    {valid ? <>
      <p className="auth-otp-framing">{t("Sign in on this browser with the pairing link from the host.")}</p>
      <button type="button" className="auth-social-btn auth-social-btn--email" disabled={busy} onClick={() => void signIn()}>{t("Sign in")}</button>
      {error ? <p className="auth-error" role="alert">{error}</p> : null}
    </> : null}
  </AuthFrame>;
}
