import { useExtensions } from "@/app/extensions/registry";
import { t, useLocale } from "@/i18n/locale";
import { Message } from "@/i18n/Message";
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { AccountAuthState, AccountSession } from "../auth/accountTypes";
import { useConditionalPasskeySignIn } from "../auth/useConditionalPasskeySignIn";
import { usePasskeySignIn } from "../auth/usePasskeySignIn";
import { accountAuthEpoch } from "../auth/accountAuthEpoch";
import { canPromptForPasskey, deferPasskeyPrompt } from "../auth/passkeyPrompt";
import { fetchLoginMethods } from "../api/loginMethodsClient";
import EmailOtpForm from "./EmailOtpForm";
import PasskeyEnrollment from "./PasskeyEnrollment";
import AuthFrame from "./auth/AuthFrame";
import PasskeySignInSection from "./auth/PasskeySignInSection";

interface AccountSignInProps {
  onBack: () => void;
  /** Publish the verified session immediately, independently of enrollment. */
  onSessionEstablished?: (state: AccountAuthState) => void;
  /** Resume the original operation only after enrollment completes or is skipped. */
  onAccountSignedIn: (state: AccountAuthState) => void;
  /** Context that belongs to the card (e.g. why the session challenge opened). */
  notice?: ReactNode;
}

type Enrollment = { session: AccountSession; epoch: number; phase: "checking" | "prompt" | "error" };

export default function AccountSignIn({ onBack, onSessionEstablished, onAccountSignedIn, notice }: AccountSignInProps) {
  useLocale();
  // The installation this sign-in belongs to: the hosted product is ato.run,
  // a self-hosted installation has its own name.
  const siteName = useExtensions().labels.siteName;
  const [mode, setMode] = useState<"login" | "signup">("login");
  const [step, setStep] = useState<"email" | "code">("email");
  const [enrollment, setEnrollment] = useState<Enrollment | null>(null);
  const active = useRef(true);
  const operation = useRef(0);
  const completed = useRef(false);
  // A verified OTP owns enrollment before navigation is complete. No other
  // authentication result may publish a session or bypass that enrollment.
  const sessionEstablished = useRef(false);
  useEffect(() => {
    active.current = true;
    return () => { active.current = false; operation.current += 1; };
  }, []);

  const complete = (session: AccountSession, epoch: number) => {
    if (!active.current || completed.current || epoch !== accountAuthEpoch()) return;
    completed.current = true;
    operation.current += 1;
    onAccountSignedIn({ status: "signed_in", session });
  };
  const passkeySignedIn = (state: AccountAuthState) => {
    if (state.status !== "signed_in" || !active.current || sessionEstablished.current || completed.current) return;
    sessionEstablished.current = true;
    conditional.cancel();
    passkey.cancel();
    // The established callback commits through sinks that invalidate pending
    // auth work (see commitSignedInSession), so the epoch must be read after
    // it runs — a pre-callback epoch never matches again and completion would
    // silently never happen, stranding the UI on "Checking your passkeys…".
    onSessionEstablished?.(state);
    complete(state.session, accountAuthEpoch());
  };
  const passkey = usePasskeySignIn(passkeySignedIn);
  const conditional = useConditionalPasskeySignIn(passkeySignedIn);
  const checkMethods = async (session: AccountSession, epoch: number) => {
    if (epoch !== accountAuthEpoch()) return;
    const ticket = ++operation.current;
    setEnrollment({ session, epoch, phase: "checking" });
    try {
      const methods = await fetchLoginMethods();
      if (!active.current || ticket !== operation.current || epoch !== accountAuthEpoch()) return;
      if (methods.some(method => method.kind === "passkey") || !canPromptForPasskey(session.user.id)) {
        complete(session, epoch);
      } else {
        setEnrollment({ session, epoch, phase: "prompt" });
      }
    } catch {
      if (active.current && ticket === operation.current && epoch === accountAuthEpoch()) {
        setEnrollment({ session, epoch, phase: "error" });
      }
    }
  };
  const emailSignedIn = (session: AccountSession) => {
    if (!active.current || sessionEstablished.current || completed.current) return;
    sessionEstablished.current = true;
    conditional.cancel();
    passkey.cancel();
    // Same ordering constraint as passkeySignedIn above: read the epoch after
    // publishing the session, or the enrollment check below always observes a
    // stale generation and the sign-in screen never navigates away.
    onSessionEstablished?.({ status: "signed_in", session });
    void checkMethods(session, accountAuthEpoch());
  };
  const changeMode = (next: typeof mode) => {
    passkey.cancel();
    setStep("email");
    setMode(next);
  };
  const skip = () => {
    if (!enrollment || enrollment.epoch !== accountAuthEpoch()) return;
    deferPasskeyPrompt(enrollment.session.user.id);
    complete(enrollment.session, enrollment.epoch);
  };

  return (
    <AuthFrame notice={notice}>
        {enrollment ? (
          enrollment.phase === "prompt" ? <PasskeyEnrollment onCreated={() => complete(enrollment.session, enrollment.epoch)} onSkip={skip} /> : (
            <div className="auth-otp">
              <h1 className="auth-title"><Message message={"You’re signed in"} /></h1>
              {enrollment.phase === "checking" ? <p role="status"><Message message={"Checking your passkeys…"} /></p> : <>
                <p className="auth-error" role="alert"><Message message={"Could not check your passkeys. Your email sign-in is complete."} /></p>
                <button type="button" className="auth-link-btn" onClick={() => void checkMethods(enrollment.session, enrollment.epoch)}><Message message={"Try again"} /></button>
              </>}
              <button type="button" className="auth-link-btn" onClick={skip}><Message message={"Continue"} /></button>
            </div>
          )
        ) : <>
          <h1 className="auth-title">{step === "code" ? t("Check your email") : mode === "signup" ? t("Create an account") : t("Sign in to {{value0}}", { value0: siteName })}</h1>
          {mode === "login" && <PasskeySignInSection
            busy={passkey.busy}
            error={passkey.error || conditional.error}
            onTrigger={() => { conditional.cancel(); void passkey.trigger(); }}
          />}
          <EmailOtpForm key={mode} context="login" onStepChange={setStep} onSignedIn={emailSignedIn}
            emailAutoComplete={mode === "login" ? "username webauthn" : "email"}
            emailSubmitLabel={mode === "login" ? t("Continue with email") : t("Continue")} />
          <button type="button" className="auth-link-btn auth-mode-switch" onClick={() => changeMode(mode === "login" ? "signup" : "login")}>
            {mode === "login" ? t("Create an account") : t("Other sign-in options")}
          </button>
          <p className="auth-foot"><Message message={"By continuing, you agree to our {{value0}} and {{value1}}."} values={{ value0: <a className="link-btn" href="/legal/terms/" target="_blank" rel="noopener noreferrer"><Message message={"Terms of Service"} /></a>, value1: <a className="link-btn" href="/legal/privacy/" target="_blank" rel="noopener noreferrer"><Message message={"Privacy Policy"} /></a> }} /></p>
          <hr className="auth-divider" />
          <button type="button" className="auth-back" onClick={() => { active.current = false; operation.current += 1; conditional.cancel(); passkey.cancel(); onBack(); }}><Message message={"← Back"} /></button>
        </>}
    </AuthFrame>
  );
}
