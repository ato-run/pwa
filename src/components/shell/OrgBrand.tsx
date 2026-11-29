import { Building2 } from "lucide-react";
import type { Branding } from "@/app/branding";

type OrgBrandProps = {
  branding: Branding;
  /** Mark size in px; the name keeps its own size. */
  size?: number;
  /** Draw the organization's name beside the mark. */
  name?: boolean;
};

/**
 * The operating organization's mark: its logo when the host serves one, a
 * neutral building icon when it has a name but no logo. The layout is CSS; the
 * only inline values are the numeric size the caller chose.
 */
export default function OrgBrand({ branding, size = 24, name = false }: OrgBrandProps) {
  return (
    <span className="org-brand">
      {branding.logoUrl ? (
        <img className="org-brand__logo" src={branding.logoUrl} alt="" width={size} height={size} />
      ) : (
        <span className="org-brand__icon" aria-hidden="true" style={{ width: size, height: size }}>
          <Building2 size={Math.max(14, Math.round(size * 0.55))} />
        </span>
      )}
      {name && branding.name ? <span className="org-brand__name">{branding.name}</span> : null}
    </span>
  );
}
