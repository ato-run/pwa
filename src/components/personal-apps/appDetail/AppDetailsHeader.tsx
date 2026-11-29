import { t, useLocale } from "@/i18n/locale";
import type { ReactNode } from "react";
import { X } from "lucide-react";
import { AppIcon } from "../AppIcon";

/**
 * The Trusted Shell's heading: icon, name, the rating/byline line, Close.
 * ato.run owns every element here; the creator page below it never does.
 */
export default function AppDetailsHeader({
  name,
  iconUrl,
  icon,
  meta,
  actions,
  onClose,
}: {
  name: string;
  iconUrl?: string | null;
  icon?: ReactNode;
  /** Rating and creator byline, on the line under the name. */
  meta?: ReactNode;
  /** ato.run-owned compact actions (like, share, library, close). */
  actions?: ReactNode;
  onClose?: () => void;
}) {
  useLocale();
  return (
    <header className="app-details-header">
      {icon ?? (
        <AppIcon name={name} seed={name} listingIconUrl={iconUrl} size={40} />
      )}
      <div className="app-details-heading">
        <h1>{name}</h1>
        {meta ? <div className="app-details-header-meta">{meta}</div> : null}
      </div>
      {actions ? <div className="app-details-header-actions">{actions}</div> : null}
      {onClose ? (
        <button
          type="button"
          className="app-details-close"
          aria-label={t("Close details")}
          onClick={onClose}
        >
          <X size={20} aria-hidden="true" />
        </button>
      ) : null}
    </header>
  );
}
