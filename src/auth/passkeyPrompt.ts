const COOLDOWN_MS = 7 * 24 * 60 * 60 * 1000;
const key = (userId: string) => `ato.passkey-prompt.defer-until.${userId}`;

export function canPromptForPasskey(userId: string, now = Date.now()): boolean {
  try {
    const until = Number(localStorage.getItem(key(userId)));
    return !Number.isFinite(until) || until <= now;
  } catch { return true; }
}

export function deferPasskeyPrompt(userId: string, now = Date.now()): void {
  try { localStorage.setItem(key(userId), String(now + COOLDOWN_MS)); } catch {
    // Enrollment remains optional when browser storage is unavailable.
  }
}
