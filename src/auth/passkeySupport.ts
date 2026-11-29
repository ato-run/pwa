// A missing platform authenticator does NOT rule out security keys or another
// device. Only test for the browser's WebAuthn API in a secure context.
export function supportsPasskeys(): boolean {
  return typeof window !== "undefined" && window.isSecureContext === true &&
    typeof PublicKeyCredential === "function" &&
    typeof navigator.credentials?.get === "function" &&
    typeof navigator.credentials?.create === "function";
}

/** Conditional mediation is independent of platform-authenticator availability. */
export async function supportsConditionalPasskeys(): Promise<boolean> {
  if (!supportsPasskeys()) return false;
  const available = PublicKeyCredential.isConditionalMediationAvailable;
  if (typeof available !== "function") return false;
  try {
    return await available.call(PublicKeyCredential);
  } catch {
    return false;
  }
}
