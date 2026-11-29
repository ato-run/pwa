import type { MouseEventHandler, ReactNode } from "react";
import { hasCapability } from "@/app/connection";
import { appLinkProps, personalAppOpenUrl } from "./openApp";
import { SURFACE_OPEN_FORM_TARGET, surfaceOpenAction } from "./surfaceOpen";
import type { PersonalApp } from "./types";
import "./AppOpenLink.css";

type AppOpenLinkProps = {
  app: PersonalApp;
  className?: string;
  role?: string;
  ariaLabel?: string;
  onClick?: MouseEventHandler<HTMLElement>;
  children: ReactNode;
};

/**
 * The control that opens an app.
 *
 * How an app is opened is a property of the connection, not of the screen:
 *   - an anchor to the app's own address, where that address admits the
 *     signed-in person by itself;
 *   - a same-origin form POST, where the management host must first grant an
 *     app session (`surface_open_grant`).
 * Both draw the same child content with the same class.
 *
 * The self-hosted form submits into a NEW browsing context: the Library stays
 * where it was while the host's open page grants the session and forwards the
 * new tab to the app. It stays a form POST — the PWA's CSP allows forms only to
 * its own origin (`form-action 'self'`), and a scripted `window.open` would be
 * at the mercy of popup blockers. The hosted connection keeps its new-tab link.
 */
export default function AppOpenLink(props: AppOpenLinkProps) {
  if (!hasCapability("surface_open_grant")) return <NewTabLink {...props} />;
  return <GrantForm {...props} />;
}

/** Where the app's own address admits the visitor: an ordinary new-tab link. */
function NewTabLink({
  app,
  className,
  role,
  ariaLabel,
  onClick,
  children,
}: AppOpenLinkProps) {
  return (
    <a
      className={className}
      role={role}
      aria-label={ariaLabel}
      {...appLinkProps(personalAppOpenUrl(app))}
      onClick={onClick}
    >
      {children}
    </a>
  );
}

/**
 * The host grants the app session by POSTing to its own origin. The browser
 * follows that POST at the top level of a new tab, where the host's open page
 * hands the browser to the app; the session is granted to that tab, so the
 * Library tab keeps its own state.
 *
 * No ticket passes through this page: the browser sends the form's Origin and
 * follows the redirect, and the PWA's CSP (`form-action 'self'`) allows exactly
 * this same-origin form.
 */
function GrantForm({
  app,
  className,
  role,
  ariaLabel,
  onClick,
  children,
}: AppOpenLinkProps) {
  return (
    <form
      className="app-open-form"
      method="post"
      action={surfaceOpenAction(app.instance_id)}
      {...SURFACE_OPEN_FORM_TARGET}
    >
      <button
        type="submit"
        className={className}
        role={role}
        aria-label={ariaLabel}
        onClick={onClick}
      >
        {children}
      </button>
    </form>
  );
}
