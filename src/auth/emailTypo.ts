/**
 * Best-effort "did you mean …@gmail.com?" suggestion for a mistyped email
 * domain. Purely a UX nicety on the email-entry step — never blocks
 * submission, never rewrites what the user typed, and never contacts the
 * server (so it leaks nothing about which addresses exist). Suggests only when
 * the domain is a near-miss (edit distance 1–2) of a common provider AND is not
 * itself already a known-good domain.
 */

const COMMON_DOMAINS = [
  "gmail.com",
  "googlemail.com",
  "yahoo.com",
  "yahoo.co.jp",
  "ymail.com",
  "hotmail.com",
  "outlook.com",
  "outlook.jp",
  "live.com",
  "icloud.com",
  "me.com",
  "proton.me",
  "protonmail.com",
  "aol.com",
  "docomo.ne.jp",
  "ezweb.ne.jp",
  "au.com",
  "softbank.ne.jp",
];

function levenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  let prev = Array.from({ length: n + 1 }, (_, i) => i);
  let curr = new Array<number>(n + 1);
  for (let i = 1; i <= m; i += 1) {
    curr[0] = i;
    for (let j = 1; j <= n; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
    }
    [prev, curr] = [curr, prev];
  }
  return prev[n];
}

/**
 * Returns a corrected full email address (e.g. `a@gmial.com` → `a@gmail.com`)
 * when the domain looks like a typo of a common provider, or `null` when
 * nothing is confidently suggestable (empty/short domain, already a known
 * domain, or too far from any known one to be a safe guess).
 */
export function suggestEmailCorrection(email: string): string | null {
  const trimmed = email.trim();
  const at = trimmed.lastIndexOf("@");
  if (at <= 0 || at === trimmed.length - 1) return null;
  const local = trimmed.slice(0, at);
  const domain = trimmed.slice(at + 1).toLowerCase();
  if (!domain.includes(".")) return null;
  if (COMMON_DOMAINS.includes(domain)) return null;

  let best: string | null = null;
  let bestDistance = Infinity;
  for (const candidate of COMMON_DOMAINS) {
    const distance = levenshtein(domain, candidate);
    // Only suggest a near-miss: distance 1 always, distance 2 only for longer
    // domains where two edits is still a plausible typo (not a different word).
    const threshold = candidate.length >= 9 ? 2 : 1;
    if (distance > 0 && distance <= threshold && distance < bestDistance) {
      best = candidate;
      bestDistance = distance;
    }
  }
  if (!best) return null;
  return `${local}@${best}`;
}
