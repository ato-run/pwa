import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { t } from "@/i18n/locale";
import { useBranding } from "@/app/extensions/registry";
import { Message } from "@/i18n/Message";
import { useEmailOtp } from "@/auth/useEmailOtp";
import { usePasskeySignIn } from "@/auth/usePasskeySignIn";
import AuthFrame from "@/components/auth/AuthFrame";
import EmailOtpFields from "@/components/auth/EmailOtpFields";
import PasskeySignInSection from "@/components/auth/PasskeySignInSection";
import { brandingSignInHeading } from "./branding";

type MethodProps = { onSignedIn: () => void };
type AutoMethod = "no_auth" | "trusted_proxy";

/** The methods "auto" can sign in with, in the order to prefer them: no_auth
 *  is the host saying every visitor is trusted, so it outranks the network. */
const AUTO_METHODS: readonly AutoMethod[] = ["no_auth", "trusted_proxy"];
const AUTO_ENDPOINTS: Record<AutoMethod, string> = {
  no_auth: "/v1/selfhost/auth/no-auth",
  trusted_proxy: "/v1/selfhost/auth/trusted-proxy",
};

function PasswordSignIn({ onSignedIn }: MethodProps) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const data = new FormData(event.currentTarget);
    setBusy(true);
    setError("");
    try {
      const { accountAuthClient } = await import("@/auth/accountAuthClient");
      const result = await accountAuthClient.signIn.email({
        email: String(data.get("email")).trim(),
        password: String(data.get("password")),
      });
      if (result.error) throw new Error(result.error.message || String(result.error.status));
      onSignedIn();
    } catch (cause) {
      setError(t("Sign-in failed: {{value0}}", { value0: cause instanceof Error ? cause.message : String(cause) }));
      setBusy(false);
    }
  }
  return <form className="auth-otp" onSubmit={submit}>
    <label className="auth-otp-label" htmlFor="selfhost-password-email">{t("Email")}</label>
    <input id="selfhost-password-email" className="auth-otp-input" name="email" type="email" autoComplete="username" required />
    <label className="auth-otp-label" htmlFor="selfhost-password-password">{t("password")}</label>
    <input id="selfhost-password-password" className="auth-otp-input" name="password" type="password" autoComplete="current-password" required />
    {error && <p className="auth-error" role="alert">{error}</p>}
    <button type="submit" className="auth-social-btn auth-social-btn--email" disabled={busy}>{t("Sign in")}</button>
  </form>;
}

/** The same "or" rule the hosted sign-in draws between its methods. */
function MethodSeparator() {
  return <div className="auth-or" role="separator"><span><Message message={"or"} /></span></div>;
}

/** The host's answer: the methods it enabled, and the ones to try silently. */
async function readMethods(signal: AbortSignal): Promise<{ methods: string[]; auto: string[] }> {
  const response = await fetch("/v1/selfhost/auth", { signal, credentials: "same-origin" });
  const body: unknown = response.ok ? await response.json() : null;
  const record = body as { methods?: unknown; auto?: unknown } | null;
  if (!Array.isArray(record?.methods)) throw new Error("invalid_methods");
  const strings = (value: unknown) => Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
  return { methods: strings(record.methods), auto: strings(record?.auto) };
}

/** One automatic attempt: the cookie is the whole result this screen needs. */
async function postAutomaticMethod(method: AutoMethod): Promise<boolean> {
  try {
    const response = await fetch(AUTO_ENDPOINTS[method], {
      method: "POST",
      credentials: "same-origin",
      headers: { "content-type": "application/json" },
      body: "{}",
    });
    return response.ok;
  } catch {
    return false;
  }
}

type InteractiveMethod = "passkey" | "email_otp" | "password" | "network";

type EnabledMethods = {
  passkeyEnabled: boolean;
  emailEnabled: boolean;
  passwordEnabled: boolean;
  networkButtonEnabled: boolean;
};

/**
 * The methods the server listed, filtered to the ones this build can draw and
 * kept in the administrator's order. The network sign-in button is not a
 * method of its own: it appears where "trusted_proxy" sits in the list.
 */
export function interactiveOrder(methods: readonly string[], enabled: EnabledMethods): InteractiveMethod[] {
  const order: InteractiveMethod[] = [];
  for (const name of methods) {
    const kind: InteractiveMethod | null =
      name === "passkey" && enabled.passkeyEnabled ? "passkey"
        : name === "email_otp" && enabled.emailEnabled ? "email_otp"
          : name === "password" && enabled.passwordEnabled ? "password"
            : name === "trusted_proxy" && enabled.networkButtonEnabled ? "network"
              : null;
    if (kind && !order.includes(kind)) order.push(kind);
  }
  return order;
}

/** Offers exactly the sign-in methods the host operator enabled. */
export default function SignIn({ onSignedIn }: MethodProps) {
  const branding = useBranding();
  const [methods, setMethods] = useState<string[] | null>(null);
  const [auto, setAuto] = useState<string[]>([]);
  const [failed, setFailed] = useState(false);
  const [autoState, setAutoState] = useState<"idle" | "pending" | "failed">("idle");
  const [step, setStep] = useState<"email" | "code">("email");
  const [networkBusy, setNetworkBusy] = useState(false);
  const [networkFailed, setNetworkFailed] = useState(false);
  // The administrator's order decides what the screen offers first; the rest
  // wait behind "Other ways to sign in".
  const [otherMethodsOpen, setOtherMethodsOpen] = useState(false);
  const attempted = useRef(false);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    readMethods(controller.signal)
      .then(value => {
        if (controller.signal.aborted) return;
        setMethods(value.methods);
        setAuto(value.auto);
      })
      .catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, []);

  const passkey = usePasskeySignIn(() => onSignedIn());
  const email = useEmailOtp(() => onSignedIn(), { requireChallenge: false, ttlSeconds: 600 });

  const automaticMethod = useMemo<AutoMethod | null>(
    () => methods ? AUTO_METHODS.find(method => auto.includes(method)) ?? null : null,
    [auto, methods],
  );

  const attempt = useCallback(async (method: AutoMethod) => {
    setAutoState("pending");
    const signedIn = await postAutomaticMethod(method);
    if (!mounted.current) return;
    if (signedIn) { onSignedIn(); return; }
    setAutoState("failed");
  }, [onSignedIn]);

  // One silent attempt per mount. The ref keeps React StrictMode's doubled
  // effects from POSTing twice; the retry below calls "attempt" directly.
  useEffect(() => {
    if (!automaticMethod || attempted.current) return;
    attempted.current = true;
    void attempt(automaticMethod);
  }, [attempt, automaticMethod]);

  const attemptNetwork = useCallback(async () => {
    if (networkBusy) return;
    setNetworkBusy(true);
    setNetworkFailed(false);
    const signedIn = await postAutomaticMethod("trusted_proxy");
    if (!mounted.current) return;
    if (signedIn) { onSignedIn(); return; }
    setNetworkBusy(false);
    setNetworkFailed(true);
  }, [networkBusy, onSignedIn]);

  if (failed) return <AuthFrame wordmark="Ato" languageSelect={false}heading={brandingSignInHeading(branding)}>
    <p role="alert">{t("Could not load your data.")}</p>
    <button type="button" onClick={() => window.location.reload()}>{t("Try again")}</button>
  </AuthFrame>;

  if (!methods) return <AuthFrame wordmark="Ato" languageSelect={false}heading={brandingSignInHeading(branding)}>
    <p role="status">{t("Loading…")}</p>
  </AuthFrame>;

  const enabled = new Set(methods);
  const passkeyEnabled = enabled.has("passkey");
  const emailEnabled = enabled.has("email_otp");
  const passwordEnabled = enabled.has("password");
  const networkButtonEnabled = enabled.has("trusted_proxy") && !auto.includes("trusted_proxy");
  const pairingEnabled = enabled.has("local_pairing");
  const interactive = passkeyEnabled || emailEnabled || passwordEnabled || networkButtonEnabled;
  const heading = emailEnabled && step === "code" ? t("Check your email") : brandingSignInHeading(branding);
  // Once a code is out, the one thing to do is enter it. The other methods
  // come back with the address step ("← Use another email").
  const addressStep = step === "email";
  // The server lists the methods in the administrator's preference order, so
  // the first one it names is the one the screen offers.
  const order = interactiveOrder(methods, {
    passkeyEnabled,
    emailEnabled,
    passwordEnabled,
    networkButtonEnabled,
  });
  const first = order.length > 0 ? [order[0]] : [];
  const shownMethods = !addressStep
    ? order.filter((method) => method === "email_otp")
    : otherMethodsOpen ? order : first;
  const canRevealMore = addressStep && !otherMethodsOpen
    && (order.length > 1 || (pairingEnabled && order.length > 0));
  // A pairing link is not a method to choose between: it is the only way in
  // when the host enabled nothing interactive, and one more way otherwise.
  const showPairing = pairingEnabled && addressStep && (order.length === 0 || otherMethodsOpen);

  const method = (kind: InteractiveMethod) => {
    if (kind === "passkey") return <PasskeySignInSection
      busy={passkey.busy}
      error={passkey.error}
      onTrigger={() => void passkey.trigger()}
      separator={false}
    />;
    if (kind === "email_otp") return <EmailOtpFields
      flow={email}
      context="login"
      emailDescription="We'll send a 6-digit code to your account's email address."
      emailAutoComplete={passkeyEnabled ? "username webauthn" : "email"}
      emailSubmitLabel={t("Continue with email")}
      onStepChange={setStep}
    />;
    if (kind === "password") return <PasswordSignIn onSignedIn={onSignedIn} />;
    return <button
      type="button"
      className="auth-social-btn auth-social-btn--email"
      disabled={networkBusy}
      onClick={() => void attemptNetwork()}
    >{t("Continue with network sign-in")}</button>;
  };

  return <AuthFrame wordmark="Ato" languageSelect={false}heading={heading}>
    {autoState === "pending" ? <p role="status">{t("Signing in…")}</p> : null}
    {autoState === "failed" && !interactive ? <>
      <p className="auth-error" role="alert">{t("Could not complete sign-in. Try again.")}</p>
      <button type="button" className="auth-social-btn" onClick={() => { if (automaticMethod) void attempt(automaticMethod); }}>{t("Try again")}</button>
    </> : null}
    {shownMethods.map((kind, index) => <Fragment key={kind}>
      {index > 0 ? <MethodSeparator /> : null}
      {method(kind)}
    </Fragment>)}
    {networkFailed && shownMethods.includes("network")
      ? <p className="auth-error" role="alert">{t("Network sign-in is not available for this device.")}</p>
      : null}
    {canRevealMore ? <button
      type="button"
      className="auth-more-methods"
      onClick={() => setOtherMethodsOpen(true)}
    >{t("Other ways to sign in")}</button> : null}
    {showPairing ? <p className="auth-otp-framing">{t("To sign in with a pairing link, run pair on the host and open the link it prints.")}</p> : null}
  </AuthFrame>;
}
