import { type ReactNode } from "react";
import { isTurnstileConfigured } from "../auth/turnstile";
import { useEmailOtp } from "../auth/useEmailOtp";
import TurnstileWidget from "./TurnstileWidget";
import EmailOtpFields from "./auth/EmailOtpFields";
import type { AccountSession } from "../auth/accountTypes";

interface EmailOtpFormProps {
  /** Drives the pre-send framing copy only — the network flow is identical.
   *  "activation" adds the enumeration-safe invite framing; "login" is a plain
   *  existing-user sign-in. */
  context: "login" | "activation";
  emailAutoComplete?: "email" | "username webauthn";
  emailSubmitLabel?: string;
  onSignedIn: (session: AccountSession) => void;
  /** Rendered under the primary action on the EMAIL step only — the peer
   *  sign-in option ("Use a passkey"). Deliberately hidden on the code step:
   *  once a code is out, the one thing to do is enter it. */
  secondary?: ReactNode;
  /** Lets the surrounding screen swap its own heading/description per step
   *  ("Sign in to Ato" → "Check your email") without this component owning
   *  the page framing. */
  onStepChange?: (step: "email" | "code") => void;
}

/**
 * The email → Turnstile → send → 6-digit code UI: Ato's FIRST-PARTY sign-in,
 * shared by the Login and Activation screens. Stateless beyond `useEmailOtp`;
 * the surrounding screen owns its own heading/brand.
 */
export default function EmailOtpForm({
  context,
  onSignedIn,
  secondary,
  onStepChange,
  emailAutoComplete = "email",
  emailSubmitLabel = "Continue",
}: EmailOtpFormProps) {
  const flow = useEmailOtp(onSignedIn);
  const turnstileReady = isTurnstileConfigured();

  return (
    <EmailOtpFields
      flow={flow}
      context={context}
      emailAutoComplete={emailAutoComplete}
      emailSubmitLabel={emailSubmitLabel}
      secondary={secondary}
      onStepChange={onStepChange}
      challenge={
        <TurnstileWidget
          onToken={flow.onTurnstileToken}
          onError={flow.onTurnstileError}
          onExpire={flow.onTurnstileExpire}
          resetSignal={flow.turnstileResetSignal}
        />
      }
      hiddenChallenge={
        <TurnstileWidget
          onToken={flow.onTurnstileToken}
          onError={flow.onTurnstileError}
          onExpire={flow.onTurnstileExpire}
          resetSignal={flow.turnstileResetSignal}
        />
      }
      challengeReady={turnstileReady}
    />
  );
}
