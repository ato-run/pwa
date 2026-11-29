// The operating organization's branding. The core carries the Ato default; a
// distribution that serves one organization (the self-hosted shell) merges in
// what that organization configured, read at runtime by its entry. Hosted
// ato.run never sets it, so its screens keep the Ato look.
export type Branding = {
  /** The organization's display name. */
  name: string | null;
  /** The document-title suffix it chose. */
  pageTitle: string | null;
  /** Its primary colour, `#rrggbb`. */
  accentColor: string | null;
  /** A same-origin path to its logo. */
  logoUrl: string | null;
  /** A same-origin path to its favicon. */
  faviconUrl: string | null;
  /** Whether the organization set a name or logo; false keeps the Ato look. */
  custom: boolean;
};

/** The Ato default: every screen as it shipped. */
export const atoBranding: Branding = {
  name: null,
  pageTitle: null,
  accentColor: null,
  logoUrl: null,
  faviconUrl: null,
  custom: false,
};
