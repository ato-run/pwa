import { useCallback, useEffect, useRef, useState } from "react";
import { signInWithPasskey } from "./passkey";
import { accountAuthEpoch } from "./accountAuthEpoch";
import type { AccountAuthState } from "./accountTypes";

/** Explicit sign-in, shared by the full screen and contextual entry points. */
export function usePasskeySignIn(onSignedIn: (state: AccountAuthState) => void) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const active = useRef(true);
  const operation = useRef(0);
  const inFlight = useRef(false);
  useEffect(() => {
    active.current = true;
    return () => { active.current = false; operation.current += 1; };
  }, []);
  // Invalidate Ato operation results only. The SDK aborts the previous native
  // ceremony when the next startAuthentication starts.
  const cancel = useCallback(() => {
    operation.current += 1;
    inFlight.current = false;
    setBusy(false);
    setError(null);
  }, []);
  const trigger = useCallback(async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    const ticket = ++operation.current;
    const epoch = accountAuthEpoch();
    const current = () => active.current && ticket === operation.current && epoch === accountAuthEpoch();
    setBusy(true);
    setError(null);
    try {
      const result = await signInWithPasskey();
      if (!current()) return;
      if (result.ok) onSignedIn({ status: "signed_in", session: result.value });
      else if (!result.cancelled) setError(result.message);
    } catch {
      if (current()) setError("Could not sign in with a passkey. Try again or use email.");
    } finally {
      if (active.current && ticket === operation.current) {
        inFlight.current = false;
        setBusy(false);
      }
    }
  }, [onSignedIn]);
  return { busy, error, trigger, cancel };
}
