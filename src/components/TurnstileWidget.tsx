import { useEffect, useRef } from "react";
import {
  TURNSTILE_ACTION_EMAIL_OTP_SEND,
  loadTurnstileScript,
  turnstileSiteKey,
} from "../auth/turnstile";

interface TurnstileWidgetProps {
  /** Called with a fresh, single-use token every time the challenge solves
   *  (initial solve and after each `reset`). */
  onToken: (token: string) => void;
  /** The challenge errored — the parent should treat the token as unavailable
   *  and surface a retry. */
  onError?: () => void;
  /** The solved token expired before it was used — the parent should clear it
   *  and wait for a fresh solve (Turnstile auto-re-challenges). */
  onExpire?: () => void;
  /** Bump this number to force a fresh challenge (a new single-use token). The
   *  parent bumps it after every send so a resend never reuses a spent token. */
  resetSignal?: number;
}

/**
 * Thin React wrapper over Cloudflare Turnstile's explicit-render API (see
 * `auth/turnstile.ts`). Renders exactly one widget, keyed to the
 * `email_otp_send` action the server guard requires, and drives its lifecycle
 * imperatively: render once on mount, `reset()` on each `resetSignal` bump,
 * `remove()` on unmount. The caller owns whether to mount this at all (it must
 * only be mounted when a site key is configured).
 */
export default function TurnstileWidget({
  onToken,
  onError,
  onExpire,
  resetSignal = 0,
}: TurnstileWidgetProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const widgetIdRef = useRef<string | null>(null);
  // Keep the latest callbacks in refs so the render effect can run once (on
  // mount) without re-rendering the widget every time a parent closure changes.
  const handlersRef = useRef({ onToken, onError, onExpire });
  handlersRef.current = { onToken, onError, onExpire };
  const lastResetRef = useRef(resetSignal);

  useEffect(() => {
    let cancelled = false;
    const sitekey = turnstileSiteKey();
    if (!sitekey) return;

    void loadTurnstileScript()
      .then(() => {
        if (cancelled) return;
        const api = window.turnstile;
        const container = containerRef.current;
        if (!api || !container || widgetIdRef.current !== null) return;
        widgetIdRef.current = api.render(container, {
          sitekey,
          action: TURNSTILE_ACTION_EMAIL_OTP_SEND,
          theme: document.documentElement.getAttribute("data-theme") === "light" ? "light" : "dark",
          callback: (token: string) => handlersRef.current.onToken(token),
          "error-callback": () => handlersRef.current.onError?.(),
          "expired-callback": () => handlersRef.current.onExpire?.(),
          "timeout-callback": () => handlersRef.current.onExpire?.(),
        });
      })
      .catch(() => {
        if (!cancelled) handlersRef.current.onError?.();
      });

    return () => {
      cancelled = true;
      const api = window.turnstile;
      if (api && widgetIdRef.current !== null) {
        try {
          api.remove(widgetIdRef.current);
        } catch {
          // best-effort teardown — a double-remove or a torn-down script must
          // never throw out of an unmount.
        }
      }
      widgetIdRef.current = null;
    };
    // Mount-only: the widget is rendered once and thereafter driven by reset.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Force a fresh token whenever the parent bumps resetSignal.
  useEffect(() => {
    if (resetSignal === lastResetRef.current) return;
    lastResetRef.current = resetSignal;
    const api = window.turnstile;
    if (api && widgetIdRef.current !== null) {
      try {
        api.reset(widgetIdRef.current);
      } catch {
        // A reset before the widget finished rendering is a no-op we ignore.
      }
    }
  }, [resetSignal]);

  return <div className="turnstile-widget" ref={containerRef} />;
}
