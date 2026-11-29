/**
 * Trim + lowercase — the client-side mirror of the server's `normalizeEmail`
 * (ato-api `services/email_otp.ts`). The server already rewrites the email to
 * this canonical form on BOTH the send and verify requests (so the OTP
 * `identifier` always agrees), but normalizing here too keeps the value the
 * client sends stable regardless of how the user cased/padded it, and keeps a
 * single obvious normalization point on this side of the wire.
 */
export function normalizeEmailForOtp(raw: string): string {
  return raw.trim().toLowerCase();
}

/** A deliberately permissive "looks like an email" check for enabling the send
 *  button — the server is the real validator (better-auth's own `emailRegex`).
 *  This only gates the client UI so we never fire an obviously-incomplete
 *  address at the rate-limited endpoint. */
export function looksLikeEmail(raw: string): boolean {
  const value = raw.trim();
  // one @, at least one char before it, and a dotted domain after it.
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}
