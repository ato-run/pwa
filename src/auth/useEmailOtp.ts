import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { accountAuthEpoch } from "./accountAuthEpoch";
import { sendEmailOtp, verifyEmailOtp } from "./emailOtp";
import { looksLikeEmail } from "./emailNormalize";
import { suggestEmailCorrection } from "./emailTypo";
import type { AccountSession } from "./accountTypes";

/** OTP lifetime — matches the server email copy ("expires in 5 minutes",
 *  `email_otp.ts`'s Resend body). Used only to drive the client countdown. */
export const OTP_TTL_SECONDS = 5 * 60;
/** Minimum gap between sends. The server also rate-limits (5/min); this is the
 *  softer, user-facing cooldown so the "Resend" affordance can't be mashed. */
export const RESEND_COOLDOWN_SECONDS = 30;

export type EmailOtpStep = "email" | "code";

export interface UseEmailOtpResult {
  step: EmailOtpStep;
  email: string;
  setEmail: (value: string) => void;
  /** A "did you mean …?" correction for the typed domain, or null. */
  suggestion: string | null;
  applySuggestion: () => void;
  code: string;
  setCode: (value: string) => void;

  turnstileToken: string | null;
  turnstileResetSignal: number;
  onTurnstileToken: (token: string) => void;
  onTurnstileError: () => void;
  onTurnstileExpire: () => void;

  canSend: boolean;
  send: () => void;
  sending: boolean;

  canVerify: boolean;
  verify: () => void;
  verifying: boolean;

  canResend: boolean;
  resend: () => void;
  secondsUntilResend: number;
  secondsUntilExpiry: number;

  error: string | null;
  /** Enumeration-safe "a code was sent" confirmation (identical whether or not
   *  the address exists). Null until the first successful send. */
  notice: string | null;
  backToEmail: () => void;
}

const SENT_NOTICE =
  "We sent a 6-digit code. Check your email — you see this message whether or not an account exists.";

/**
 * The Email-OTP flow state machine, shared by the Login and Activation screens.
 * Purely network + timer state; the surrounding screens own their own framing
 * copy. `onSignedIn` fires once, with the authoritative session, after a
 * correct code.
 */
export function useEmailOtp(
  onSignedIn: (session: AccountSession) => void,
  options: { requireChallenge?: boolean; ttlSeconds?: number } = {},
): UseEmailOtpResult {
  const { requireChallenge = true, ttlSeconds = OTP_TTL_SECONDS } = options;
  const active = useRef(true);
  const operation = useRef(0);
  const inFlight = useRef(false);
  const completed = useRef(false);
  useEffect(() => {
    active.current = true;
    return () => { active.current = false; operation.current += 1; };
  }, []);
  const [step, setStep] = useState<EmailOtpStep>("email");
  const [email, setEmailRaw] = useState("");
  const [code, setCodeRaw] = useState("");
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null);
  const [turnstileResetSignal, setTurnstileResetSignal] = useState(0);
  const [sending, setSending] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [sentAt, setSentAt] = useState<number | null>(null);
  // A monotonic tick so the countdown re-renders once per second while on the
  // code step. Kept off the render path otherwise.
  const [now, setNow] = useState(() => Date.now());

  const setEmail = useCallback((value: string) => {
    setEmailRaw(value);
    setError(null);
  }, []);

  const setCode = useCallback((value: string) => {
    // Keep only digits, cap at 6 — tolerates paste of "123 456" / "123-456".
    setCodeRaw(value.replace(/\D/g, "").slice(0, 6));
    setError(null);
  }, []);

  const suggestion = useMemo(
    () => (step === "email" ? suggestEmailCorrection(email) : null),
    [step, email],
  );
  const applySuggestion = useCallback(() => {
    if (suggestion) setEmail(suggestion);
  }, [suggestion, setEmail]);

  const onTurnstileToken = useCallback((token: string) => setTurnstileToken(token), []);
  const onTurnstileError = useCallback(() => {
    setTurnstileToken(null);
    setError("Verification could not load or complete. Check your connection and content blockers, then reload to try again.");
  }, []);
  const onTurnstileExpire = useCallback(() => setTurnstileToken(null), []);

  // Drive the per-second countdown only while a code is outstanding.
  useEffect(() => {
    if (step !== "code" || sentAt === null) return;
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [step, sentAt]);

  const secondsUntilExpiry =
    sentAt === null
      ? 0
      : Math.max(0, ttlSeconds - Math.floor((now - sentAt) / 1000));
  const secondsUntilResend =
    sentAt === null
      ? 0
      : Math.max(0, RESEND_COOLDOWN_SECONDS - Math.floor((now - sentAt) / 1000));

  const dispatchSend = useCallback(
    async (isResend: boolean) => {
      if (requireChallenge && !turnstileToken) {
        setError("Complete the verification check, then try again.");
        return;
      }
      if (inFlight.current || completed.current) return;
      inFlight.current = true;
      const ticket = ++operation.current;
      const epoch = accountAuthEpoch();
      const current = () => active.current && ticket === operation.current && epoch === accountAuthEpoch();
      setSending(true);
      setError(null);
      try {
        const result = await (requireChallenge
          ? sendEmailOtp({ email, turnstileToken: turnstileToken! })
          : sendEmailOtp({ email }));
        if (!current()) return;
        if (result.ok) {
          setStep("code");
          setSentAt(Date.now());
          setNow(Date.now());
          setNotice(SENT_NOTICE);
          if (isResend) setCodeRaw("");
        } else if (result.reason === "unknown_email") {
          // No account uses that address, so no code is on its way: stay on
          // the address step (even for a resend), keep the typed address and
          // show the reason there. No countdown may start.
          setStep("email");
          setSentAt(null);
          setNotice(null);
          setCodeRaw("");
          setError(result.message);
        } else setError(result.message);
      } catch {
        if (current()) setError("Could not send a code. Please try again.");
      } finally {
        if (active.current && ticket === operation.current) {
          inFlight.current = false;
          setSending(false);
          // Turnstile tokens are single-use, including failed sends.
          setTurnstileToken(null);
          setTurnstileResetSignal(n => n + 1);
        }
      }
    },
    [email, requireChallenge, turnstileToken],
  );

  const canSend =
    step === "email" &&
    looksLikeEmail(email) &&
    (!requireChallenge || !!turnstileToken) &&
    !sending &&
    !verifying;
  const send = useCallback(() => {
    if (!canSend) return;
    void dispatchSend(false);
  }, [canSend, dispatchSend]);

  const canResend =
    step === "code" &&
    secondsUntilResend === 0 &&
    (!requireChallenge || !!turnstileToken) &&
    !sending &&
    !verifying;
  const resend = useCallback(() => {
    if (!canResend) return;
    void dispatchSend(true);
  }, [canResend, dispatchSend]);

  const canVerify = step === "code" && code.length === 6 && !verifying && !sending;
  const verify = useCallback(() => {
    if (!canVerify || inFlight.current || completed.current) return;
    inFlight.current = true;
    const ticket = ++operation.current;
    const epoch = accountAuthEpoch();
    const current = () => active.current && ticket === operation.current && epoch === accountAuthEpoch();
    setVerifying(true);
    setError(null);
    void (async () => {
      try {
        const result = await verifyEmailOtp({ email, otp: code });
        if (!current()) return;
        if (result.ok) {
          completed.current = true;
          onSignedIn(result.session);
        } else {
          setError(result.message);
          if (result.reason === "expired" || result.reason === "too_many_attempts") setCodeRaw("");
        }
      } catch {
        if (current()) setError("Could not finish signing in. Please try again.");
      } finally {
        if (active.current && ticket === operation.current) {
          inFlight.current = false;
          setVerifying(false);
        }
      }
    })();
  }, [canVerify, email, code, onSignedIn]);

  const backToEmail = useCallback(() => {
    operation.current += 1;
    inFlight.current = false;
    setSending(false);
    setVerifying(false);
    setStep("email");
    setCodeRaw("");
    setError(null);
    setNotice(null);
    setSentAt(null);
    // Force a fresh challenge for the next send.
    setTurnstileToken(null);
    setTurnstileResetSignal((n) => n + 1);
  }, []);

  return {
    step,
    email,
    setEmail,
    suggestion,
    applySuggestion,
    code,
    setCode,
    turnstileToken,
    turnstileResetSignal,
    onTurnstileToken,
    onTurnstileError,
    onTurnstileExpire,
    canSend,
    send,
    sending,
    canVerify,
    verify,
    verifying,
    canResend,
    resend,
    secondsUntilResend,
    secondsUntilExpiry,
    error,
    notice,
    backToEmail,
  };
}
