import { useBranding } from "@/app/extensions/registry";
import AtoLogo from "./AtoLogo";
import OrgBrand from "./OrgBrand";

type HeaderBrandProps = {
  className: string;
  label: string;
  title?: string;
  href?: string;
  onClick?: () => void;
  size?: number;
};

/** The header's brand mark. Ato's lockup by default; the operating
 *  organization's logo and name when a distribution installed branding.
 *  A link on static pages, a navigation button in the app. */
export default function HeaderBrand({ className, label, title, href, onClick, size = 24 }: HeaderBrandProps) {
  const branding = useBranding();
  const logo = branding.custom
    ? <OrgBrand branding={branding} size={size} name />
    : <AtoLogo size={size} />;
  if (href) {
    return (
      <a className={className} href={href} aria-label={label} title={title}>
        {logo}
      </a>
    );
  }
  return (
    <button type="button" className={className} onClick={onClick} aria-label={label} title={title}>
      {logo}
    </button>
  );
}
