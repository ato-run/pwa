import type { ReactNode } from "react";

type HeaderActionProps = {
  className: string;
  href?: string;
  onClick?: () => void;
  label?: string;
  title?: string;
  current?: boolean;
  ariaHasPopup?: "menu" | "dialog";
  ariaExpanded?: boolean;
  children: ReactNode;
};

/** Studio / sign-in / similar header action: a link on static pages, a button in the app. */
export default function HeaderAction({
  className,
  href,
  onClick,
  label,
  title,
  current,
  ariaHasPopup,
  ariaExpanded,
  children,
}: HeaderActionProps) {
  if (href) {
    return (
      <a className={className} href={href} aria-label={label} title={title} aria-current={current ? "page" : undefined}>
        {children}
      </a>
    );
  }
  return (
    <button
      type="button"
      className={className}
      onClick={onClick}
      aria-label={label}
      title={title}
      aria-current={current ? "page" : undefined}
      aria-haspopup={ariaHasPopup}
      aria-expanded={ariaExpanded}
    >
      {children}
    </button>
  );
}
