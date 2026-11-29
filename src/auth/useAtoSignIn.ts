import { useCallback, useState } from "react";
import type { SignInInitiationResult } from "./accountCallback";

/**
 * Shared "take me to Ato's sign-in screen" busy/error state — mirrors
 * usePasskeySignIn.ts's shape exactly, so the two sign-in affordances behave
 * identically from the user's point of view: a disabled/busy button while in
 * flight, and an inline error on failure.
 *
 * Reused across every entry point that renders a plain "Sign in" button
 * (AccountStatus.tsx) instead of each copying the same
 * await/error logic.
 *
 * Replaces the former `useGitHubSignIn`: `initiateSignIn()` no longer starts a
 * GitHub OAuth round-trip, it navigates to the first-party `/sign-in` screen
 * (Email OTP + passkey). The `{ ok, message }` contract is unchanged, so this
 * hook still surfaces a failure in-app rather than discarding the promise.
 */
export function useAtoSignIn(onSignIn: () => Promise<SignInInitiationResult>) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const trigger = useCallback(async () => {
    setBusy(true);
    setError(null);
    const result = await onSignIn();
    setBusy(false);
    if (!result.ok) setError(result.message);
    // On success the navigation to /sign-in has already begun — there is
    // nothing further to do here.
  }, [onSignIn]);

  return { busy, error, trigger };
}
