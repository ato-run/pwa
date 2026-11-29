import { useCallback, useEffect, useRef, useState } from "react";
import type { AccountAuthState } from "./accountTypes";
import { accountAuthEpoch } from "./accountAuthEpoch";
import { signInWithPasskey } from "./passkey";
import { supportsConditionalPasskeys } from "./passkeySupport";

/** Browser credential autofill: pending is normal and never makes the form busy. */
export function useConditionalPasskeySignIn(onSignedIn: (state: AccountAuthState) => void) {
  const [error, setError] = useState<string | null>(null);
  const callback = useRef(onSignedIn);
  callback.current = onSignedIn;
  const operation = useRef(0);
  const started = useRef(false);
  const cancelled = useRef(false);
  const cancel = useCallback(() => {
    // Invalidate Ato results, not the native ceremony. A subsequent explicit
    // SDK authentication aborts the previous navigator.credentials.get().
    cancelled.current = true;
    operation.current += 1;
    setError(null);
  }, []);

  useEffect(() => {
    const ticket = ++operation.current;
    const epoch = accountAuthEpoch();
    const current = () => !cancelled.current && ticket === operation.current && epoch === accountAuthEpoch();
    void (async () => {
      try {
        // Await capability detection after the real email input has mounted.
        // Checking the ticket after await also handles StrictMode effect replay.
        if (!await supportsConditionalPasskeys() || !current() || started.current) return;
        if (!document.querySelector("input[autocomplete$='webauthn']")) return;
        started.current = true;
        const result = await signInWithPasskey({ autoFill: true });
        if (!current()) return;
        if (result.ok) callback.current({ status: "signed_in", session: result.value });
        else if (result.stage === "session") setError(result.message);
      } catch {
        // Unsupported autofill, no choice, aborts and pre-session failures are
        // silent. Explicit passkey and email sign-in remain available.
      }
    })();
    return () => { operation.current += 1; };
  }, []);

  return { error, cancel };
}
