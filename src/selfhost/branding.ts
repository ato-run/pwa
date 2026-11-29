// The self-hosted installation's branding, read from the host before the first
// render. The API is optional: an older host answers 404, and anything that
// goes wrong (timeout, non-200, a body that does not validate) leaves the Ato
// default in place. Nothing here is compiled into the bundle.
import { atoBranding, type Branding } from "@/app/branding";
import { t } from "@/i18n/locale";

/** Where the host serves the organization's branding. */
export const BRANDING_ENDPOINT = "/v1/selfhost/branding";
/** Logo and favicon URLs must name an asset under this same-origin prefix. */
export const BRANDING_ASSET_PREFIX = "/v1/selfhost/branding/";
/** The host has 1.5 s to answer; a slower brand is not worth a blank screen. */
export const BRANDING_TIMEOUT_MS = 1500;
/**
 * A host that was still starting when the page asked first gets one longer
 * read after the first paint. The fallback is not final: a brand that arrives
 * late is installed into the live extension set, so every route shows it.
 */
export const BRANDING_SETTLE_TIMEOUT_MS = 5000;
const MAX_TEXT = 80;
const COLOR = /^#[0-9a-fA-F]{6}$/;

type BrandingBody = {
  display_name?: unknown;
  page_title?: unknown;
  accent_color?: unknown;
  logo_url?: unknown;
  favicon_url?: unknown;
};

/** A nullable string field: absent/null is null, a non-string or a blank or
 *  over-long string makes the whole body malformed. */
function text(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== "string") throw new Error("invalid_branding");
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (trimmed.length > MAX_TEXT) throw new Error("invalid_branding");
  return trimmed;
}

/** A nullable same-origin asset path under the branding endpoint. Resolving
 *  it against a throwaway origin rejects another origin and any path that only
 *  starts with the prefix before its dot segments normalise away. */
function asset(value: unknown): string | null {
  const path = text(value);
  if (path === null) return null;
  let resolved: URL;
  try {
    resolved = new URL(path, "https://selfhost.invalid");
  } catch {
    throw new Error("invalid_branding");
  }
  if (resolved.origin !== "https://selfhost.invalid" || !resolved.pathname.startsWith(BRANDING_ASSET_PREFIX)) {
    throw new Error("invalid_branding");
  }
  return path;
}

/** Map the API body to the branding the screens read. Throws on a malformed
 *  body so the caller can fall back to the Ato default as a whole. */
export function parseBranding(body: unknown): Branding {
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    throw new Error("invalid_branding");
  }
  const record = body as BrandingBody;
  const name = text(record.display_name);
  const pageTitle = text(record.page_title);
  const accent = text(record.accent_color);
  if (accent !== null && !COLOR.test(accent)) throw new Error("invalid_branding");
  const logoUrl = asset(record.logo_url);
  const faviconUrl = asset(record.favicon_url);
  return {
    name,
    pageTitle,
    accentColor: accent,
    logoUrl,
    faviconUrl,
    custom: name !== null || logoUrl !== null,
  };
}

/** `#ffffff` or `#111111`, whichever the accent contrasts with more (WCAG). */
export function brandForeground(accent: string): "#ffffff" | "#111111" {
  const white = contrastRatio(accent, "#ffffff");
  const ink = contrastRatio(accent, "#111111");
  return white >= ink ? "#ffffff" : "#111111";
}

function channel(value: number): number {
  const part = value / 255;
  return part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4;
}

export function relativeLuminance(hex: string): number {
  return 0.2126 * channel(parseInt(hex.slice(1, 3), 16))
    + 0.7152 * channel(parseInt(hex.slice(3, 5), 16))
    + 0.0722 * channel(parseInt(hex.slice(5, 7), 16));
}

function contrastRatio(first: string, second: string): number {
  const a = relativeLuminance(first);
  const b = relativeLuminance(second);
  const [light, dark] = a >= b ? [a, b] : [b, a];
  return (light + 0.05) / (dark + 0.05);
}

/**
 * The organization's requested look, applied with the DOM's own style APIs:
 * the page's CSP allows no inline style element and no style attribute string.
 * Logo and favicon URLs are same-origin paths already validated by the parser.
 */
export function applyBranding(branding: Branding, doc: Document = document): void {
  // The tab shows the same mark as the sign-in screen: the organization's own
  // favicon, else its logo.
  const icon = branding.faviconUrl ?? branding.logoUrl;
  if (icon) setFavicon(icon, doc);
  if (!branding.accentColor) return;
  const root = doc.documentElement;
  root.style.setProperty("--brand-accent", branding.accentColor);
  root.style.setProperty("--brand-accent-fg", brandForeground(branding.accentColor));
}

/** Point the document's icon at the organization's favicon, keeping one link. */
function setFavicon(href: string, doc: Document): void {
  const existing = doc.querySelectorAll<HTMLLinkElement>('link[rel="icon"]');
  const link = existing[0] ?? doc.createElement("link");
  if (!existing[0]) {
    link.rel = "icon";
    doc.head.appendChild(link);
  }
  link.setAttribute("href", href);
  // Older links would win over the first one in some browsers.
  for (const stale of [...existing].slice(1)) stale.remove();
}

/** The document-title suffix: the organization's page title, then its name. */
export function brandingSiteName(branding: Branding): string {
  return branding.pageTitle ?? branding.name ?? "Ato";
}

/** The sign-in heading the brand asks for: the organization's name, or Ato's. */
export function brandingSignInHeading(branding: Branding): string {
  return branding.custom && branding.name
    ? t("Sign in to {{name}}", { name: branding.name })
    : t("Sign in to Ato");
}

type LoadOptions = {
  /** Injected in tests; the entry uses the page's own fetch. */
  fetch?: typeof fetch;
  timeoutMs?: number;
};

/**
 * Read the installation's branding. Never rejects: every failure is the Ato
 * default, which is also what an older host (404) gets.
 */
export async function loadBranding({
  fetch: doFetch = fetch,
  timeoutMs = BRANDING_TIMEOUT_MS,
}: LoadOptions = {}): Promise<Branding> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await doFetch(BRANDING_ENDPOINT, {
      signal: controller.signal,
      credentials: "same-origin",
    });
    if (!response.ok || response.status !== 200) return atoBranding;
    return parseBranding(await response.json());
  } catch {
    return atoBranding;
  } finally {
    clearTimeout(timer);
  }
}
