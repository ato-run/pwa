import { t, useLocale } from "@/i18n/locale";
import { Message } from "@/i18n/Message";
import { useEffect, useRef, type ReactNode } from "react";
import { looksLikeEmail } from "../../auth/emailNormalize";
import type { UseEmailOtpResult } from "../../auth/useEmailOtp";

// The established CSS hooks of the challenge slots.
const CHALLENGE_WRAPPER_CLASS = "auth-otp-turnstile";
const HIDDEN_CHALLENGE_WRAPPER_CLASS = "auth-otp-turnstile auth-otp-turnstile--hidden";

export interface EmailOtpFieldsProps {
  flow: UseEmailOtpResult;
  /** Drives the pre-send framing copy only — the network flow is identical.
   *  "activation" adds the enumeration-safe invite framing; "login" is a plain
   *  existing-user sign-in. */
  context: "login" | "activation";
  emailAutoComplete?: "email" | "username webauthn";
  emailSubmitLabel?: string;
  /** Rendered under the primary action on the EMAIL step only — the peer
   *  sign-in option ("Use a passkey"). Deliberately hidden on the code step:
   *  once a code is out, the one thing to do is enter it. */
  secondary?: ReactNode;
  /** Lets the surrounding screen swap its own heading/description per step
   *  ("Sign in to Ato" → "Check your email") without this component owning
   *  the page framing. */
  onStepChange?: (step: "email" | "code") => void;
  /** Optional challenge UI rendered on the email step. */
  challenge?: ReactNode;
  /** Optional challenge UI kept mounted on the code step so a resend already
   *  holds a fresh token. The wrapper is visually clipped and inert. */
  hiddenChallenge?: ReactNode;
  /** Whether the surrounding build has its challenge infrastructure enabled. */
  challengeReady?: boolean;
  /** Replaces the email-step description. Hosted keeps the shared
   *  enumeration-safe sentence; a server that answers "no such account" must
   *  not promise that the message is the same either way. */
  emailDescription?: string;
}

function formatCountdown(totalSeconds: number): string {
  const m = Math.floor(totalSeconds / 60);
  const s = totalSeconds % 60;
  return `${m}:${s.toString().padStart(2, "0")}`;
}

/**
 * The reusable email → send → 6-digit code fields. State lives in
 * `useEmailOtp`; challenge UI is supplied through slots so this component can
 * be used by both hosted and self-hosted sign-in screens.
 */
export default function EmailOtpFields({
  flow,
  context,
  secondary,
  onStepChange,
  emailAutoComplete = "email",
  emailSubmitLabel = "Continue",
  challenge,
  hiddenChallenge,
  challengeReady = true,
  emailDescription,
}: EmailOtpFieldsProps) {
  useLocale();
  const hiddenChallengeWrapper = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    onStepChange?.(flow.step);
  }, [flow.step, onStepChange]);

  /**
   * The code step can keep a second challenge mounted, clipped to 1px, so a
   * resend already holds a fresh token. Clipping hides it from the eye but
   * not from the keyboard: its iframe stayed in the tab order, so Tab landed
   * on a control nobody could see. `inert` removes the whole subtree from
   * focus and from the accessibility tree. Set imperatively because React
   * 18's typings do not know the attribute.
   */
  useEffect(() => {
    hiddenChallengeWrapper.current?.setAttribute("inert", "");
  }, [flow.step]);

  /**
   * Why the send button is disabled. The button alone gives no reason, and a
   * dead-looking primary action is the most common dead end on this screen.
   */
  const sendHint =
    flow.step === "email" && !flow.canSend && !flow.sending
      ? !flow.email.trim()
        ? t("Enter your email to continue.")
        : !looksLikeEmail(flow.email)
          ? t("Enter a valid email address.")
          : challenge && !flow.turnstileToken
            ? t("Complete the bot check to continue.")
            : null
      : null;

  if (!challengeReady) {
    return (
      <p className="auth-otp-unavailable" role="note"><Message message={"Email sign-in is unavailable in this build. Use a passkey, or try again later."} /></p>
    );
  }

  if (flow.step === "email") {
    const framing =
      emailDescription ??
      (context === "activation"
        ? "We'll send a code to the invited address. You see the same message whether or not an account exists."
        : "We'll send a 6-digit code to your email. You see the same message whether or not an account exists.");
    return (
      <form
        className="auth-otp"
        onSubmit={(e) => {
          e.preventDefault();
          flow.send();
        }}
      >
        <p className="auth-otp-framing"><Message message={framing} /></p>
        <label className="auth-otp-label" htmlFor="auth-otp-email"><Message message={"Email"} /></label>
        <input
          id="auth-otp-email"
          className="auth-otp-input"
          type="email"
          name="email"
          autoComplete={emailAutoComplete}
          inputMode="email"
          autoCapitalize="none"
          spellCheck={false}
          placeholder={t("you@example.com")}
          value={flow.email}
          onChange={(e) => flow.setEmail(e.target.value)}
          disabled={flow.sending}
          autoFocus={emailAutoComplete === "email"}
        />
        {flow.suggestion ? (
          <button
            type="button"
            className="auth-otp-suggestion"
            onClick={flow.applySuggestion}
          ><Message message={"Did you mean {{value0}}?"} values={{ value0: <strong>{flow.suggestion}</strong> }} /></button>
        ) : null}

        {challenge ? (
          <div className={CHALLENGE_WRAPPER_CLASS}>
            {challenge}
          </div>
        ) : null}

        {flow.error ? (
          <p className="auth-error" role="alert">
            {t(flow.error)}
          </p>
        ) : null}

        <button
          type="submit"
          className="auth-social-btn auth-social-btn--email"
          disabled={!flow.canSend}
          aria-describedby={sendHint ? "auth-otp-send-hint" : undefined}
        >
          {flow.sending ? t("Sending…") : t(emailSubmitLabel)}
        </button>
        {sendHint ? (
          <p className="auth-otp-hint" id="auth-otp-send-hint">{sendHint}</p>
        ) : null}

        {secondary ? (
          <>
            <div className="auth-or" role="separator">
              <span><Message message={"or"} /></span>
            </div>
            {secondary}
          </>
        ) : null}
      </form>
    );
  }

  // step === "code"
  return (
    <form
      className="auth-otp"
      onSubmit={(e) => {
        e.preventDefault();
        flow.verify();
      }}
    >
      <p className="auth-otp-notice" role="status"><Message message={"We sent a 6-digit code to {{value0}}."} values={{ value0: <strong>{flow.email}</strong> }} /></p>

      <label className="auth-otp-label" htmlFor="auth-otp-code"><Message message={"6-digit code"} /></label>
      <input
        id="auth-otp-code"
        className="auth-otp-input auth-otp-input--code"
        type="text"
        name="otp"
        autoComplete="one-time-code"
        inputMode="numeric"
        pattern="[0-9]*"
        maxLength={6}
        placeholder="123456"
        value={flow.code}
        onChange={(e) => flow.setCode(e.target.value)}
        disabled={flow.verifying}
        autoFocus
      />

      <p className="auth-otp-expiry">
        {flow.secondsUntilExpiry > 0
          ? t("This code expires in {{value0}}", { value0: formatCountdown(flow.secondsUntilExpiry) })
          : t("That code expired. Request a new one.")}
      </p>

      {flow.error ? (
        <p className="auth-error" role="alert">
          {t(flow.error)}
        </p>
      ) : null}

      <button
        type="submit"
        className="auth-social-btn auth-social-btn--email"
        disabled={!flow.canVerify}
      >
        {flow.verifying ? t("Verifying…") : t("Verify")}
      </button>

      <div className="auth-otp-actions">
        <span className="auth-otp-actions-label"><Message message={"Didn't get it?"} /></span>
        <button
          type="button"
          className="auth-link-btn"
          onClick={flow.resend}
          disabled={!flow.canResend}
        >
          {flow.secondsUntilResend > 0
            ? t("Resend code ({{value0}}s)", { value0: flow.secondsUntilResend })
            : t("Resend code")}
        </button>
      </div>
      <button
        type="button"
        className="auth-link-btn auth-otp-back"
        onClick={flow.backToEmail}
      ><Message message={"← Use another email"} /></button>

      {hiddenChallenge ? (
        <div className={HIDDEN_CHALLENGE_WRAPPER_CLASS} aria-hidden="true" ref={hiddenChallengeWrapper}>
          {hiddenChallenge}
        </div>
      ) : null}
    </form>
  );
}
