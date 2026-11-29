import type { ReactNode } from "react";
import LanguageSelect from "@/i18n/LanguageSelect";
import { useBranding } from "@/app/extensions/registry";
import AtoLogo from "@/components/shell/AtoLogo";
import OrgBrand from "@/components/shell/OrgBrand";

interface AuthFrameProps {
  wordmark?: string;
  notice?: ReactNode;
  /** The card's heading. Drawn by the frame so a brand can reword it where
   *  the logo and the footer are decided; absent leaves today's card. */
  heading?: ReactNode;
  /** The card's own language picker. A distribution whose shell offers the
   *  language after sign-in can leave it out; the page then follows the
   *  browser's language. */
  languageSelect?: boolean;
  children: ReactNode;
}

/**
 * The shared sign-in card. With Ato branding it is exactly the hosted card:
 * the Ato lockup, the caller's heading, no footer. An operating organization's
 * branding replaces the lockup, names it in the heading, and adds the small
 * "Powered by Ato" footer.
 */
export default function AuthFrame({ wordmark, notice, heading, languageSelect = true, children }: AuthFrameProps) {
  const branding = useBranding();
  return (
    <div className="auth-screen">
      <div className="auth-card">
        {languageSelect ? <LanguageSelect compact /> : null}
        <div className="auth-brand">
          {branding.custom
            ? <OrgBrand branding={branding} size={30} />
            : <AtoLogo size={30} wordmark={wordmark} />}
        </div>
        {notice ? <div className="auth-notice">{notice}</div> : null}
        {heading ? <h1 className="auth-title">{heading}</h1> : null}
        {children}
        {branding.custom ? (
          <p className="auth-powered">
            {/* A product attribution, kept in English in every language. */}
            <span lang="en">Powered by</span>
            <AtoLogo size={16} wordmark="Ato" />
          </p>
        ) : null}
      </div>
    </div>
  );
}
