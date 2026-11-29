import { useEffect, useRef, useState } from "react";
import { addPasskey } from "./passkey";
import { accountAuthEpoch } from "./accountAuthEpoch";

/** Shared explicit-button registration for onboarding and Settings. */
export function usePasskeyRegistration(onCreated: () => void, add = addPasskey) {
  const active = useRef(true);
  const operation = useRef(0);
  const inFlight = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    active.current = true;
    return () => { active.current = false; operation.current += 1; };
  }, []);

  const cancel = () => {
    operation.current += 1;
    inFlight.current = false;
    setBusy(false);
  };
  const create = async () => {
    if (inFlight.current) return;
    const ticket = ++operation.current;
    const epoch = accountAuthEpoch();
    const current = () => active.current && ticket === operation.current && epoch === accountAuthEpoch();
    inFlight.current = true;
    setBusy(true);
    setError(null);
    try {
      const result = await add();
      if (!current()) return;
      if (result.ok) onCreated();
      else if (!result.cancelled) setError(result.message);
    } catch {
      if (current()) setError("Could not create a passkey. Try again, or continue without one.");
    } finally {
      if (active.current && ticket === operation.current) {
        inFlight.current = false;
        setBusy(false);
      }
    }
  };
  return { busy, error, create, cancel };
}
