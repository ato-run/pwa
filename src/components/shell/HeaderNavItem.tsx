import type { ReactNode } from "react";

type HeaderNavItemProps = {
  className?: string;
  href?: string;
  onClick?: () => void;
  label?: string;
  title?: string;
  current?: boolean;
  ariaHasPopup?: "dialog" | "menu";
  icon: ReactNode;
  children: ReactNode;
};

/**
 * One primary-nav entry (icon + label). A link with href on static pages, a
 * button with onClick in the app. Both share the same markup otherwise.
 */
export default function HeaderNavItem({
  className,
  href,
  onClick,
  label,
  title,
  current,
  ariaHasPopup,
  icon,
  children,
}: HeaderNavItemProps) {
  const content = (
    <>
      {icon}
      {children}
    </>
  );
  if (href) {
    return (
      <a className={className} href={href} aria-label={label} title={title} aria-current={current ? "page" : undefined}>
        {content}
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
    >
      {content}
    </button>
  );
}
