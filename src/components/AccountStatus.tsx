import { t, useLocale } from "@/i18n/locale";
import { Message } from "@/i18n/Message";
import { Fingerprint } from "lucide-react";
import type { AccountAuthState } from "../auth/accountTypes";
import type { SignInInitiationResult } from "../auth/accountCallback";
import { usePasskeySignIn } from "../auth/usePasskeySignIn";
import { useAtoSignIn } from "../auth/useAtoSignIn";

interface AccountStatusProps {
  accountState: AccountAuthState;
  /** Take the user to Ato's own sign-in screen (Email OTP / passkey). Must be
   *  awaited and checked, not fired-and-forgotten — see accountCallback.ts's
   *  SignInInitiationResult doc comment. */
  onSignIn: () => Promise<SignInInitiationResult>;
  onSignOut: () => void;
  /**
   * Passkey sign-in resolves in-page, right here — unlike `onSignIn`, which
   * navigates away to `/sign-in` and reports its result there — so a
   * successful passkey sign-in must report the new `AccountAuthState`
   * directly. Same role as AuthCallback's `onSessionResolved` prop in App.tsx.
   */
  onAccountSignedIn: (state: AccountAuthState) => void;
}

function initialOf(label: string): string {
  const ch = label.trim().charAt(0);
  return ch ? ch.toUpperCase() : "?";
}

/**
 * Bold account header for the Settings page. Renders a single dark hero card
 * across every auth state (loading / error / signed-out / signed-in) so the
 * account identity is always the strong anchor at the top of Settings.
 */
export default function AccountStatus({
  accountState,
  onSignIn,
  onSignOut,
  onAccountSignedIn,
}: AccountStatusProps) {
  useLocale();
  const passkey = usePasskeySignIn(onAccountSignedIn);
  const signIn = useAtoSignIn(onSignIn);

  if (accountState.status === "loading") {
    return (
      <div className="settings-hero settings-hero--muted">
        <div className="settings-hero-avatar settings-hero-avatar--ghost" aria-hidden="true" />
        <div className="settings-hero-body">
          <div className="settings-hero-name"><Message message={"Checking account…"} /></div>
          <span className="settings-hero-pill settings-hero-pill--muted">
            <span className="settings-hero-pill-dot" />
            <Message message={"Connecting"} /></span>
        </div>
      </div>
    );
  }

  if (accountState.status === "error") {
    return (
      <div className="settings-hero settings-hero--muted">
        <div className="settings-hero-avatar settings-hero-avatar--ghost" aria-hidden="true">
          !
        </div>
        <div className="settings-hero-body">
          <div className="settings-hero-name"><Message message={"Account unavailable"} /></div>
          <div className="settings-hero-sub"><Message message={"The account session could not be reached."} /></div>
          {signIn.error ? <div className="settings-hero-error">{t(signIn.error)}</div> : null}
        </div>
        <button
          className="settings-hero-btn settings-hero-btn--ghost"
          disabled={signIn.busy}
          onClick={() => void signIn.trigger()}
        >
          {signIn.busy ? t("Opening sign-in…") : t("Retry sign in")}
        </button>
      </div>
    );
  }

  if (accountState.status === "signed_out") {
    const error = passkey.error ?? signIn.error;
    return (
      <div className="settings-hero settings-hero--muted">
        <div className="settings-hero-avatar settings-hero-avatar--ghost" aria-hidden="true">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none">
            <circle cx="12" cy="8" r="4" stroke="currentColor" strokeWidth="1.6" />
            <path
              d="M4 20c0-3.3 3.6-6 8-6s8 2.7 8 6"
              stroke="currentColor"
              strokeWidth="1.6"
              strokeLinecap="round"
            />
          </svg>
        </div>
        <div className="settings-hero-body">
          <div className="settings-hero-name"><Message message={"Not signed in"} /></div>
          <div className="settings-hero-sub"><Message message={"Sign in to manage your apps and account."} /></div>
          {error ? <div className="settings-hero-error">{t(error)}</div> : null}
        </div>
        <div className="settings-hero-actions">
          <button
            className="settings-hero-btn"
            disabled={signIn.busy}
            onClick={() => void signIn.trigger()}
          >
            {signIn.busy ? t("Opening sign-in…") : t("Sign in")}
          </button>
          <button
            type="button"
            className="settings-hero-btn settings-hero-btn--ghost"
            disabled={passkey.busy}
            onClick={() => void passkey.trigger()}
          >
            <Fingerprint size={13} aria-hidden="true" />
            {passkey.busy ? t("Waiting for passkey…") : t("Use a passkey")}
          </button>
        </div>
      </div>
    );
  }

  // signed_in
  const { user } = accountState.session;
  const displayName = user.name ?? user.email ?? user.id;
  const sub = user.email && user.name ? user.email : null;

  return (
    <div className="settings-hero">
      <div className="settings-hero-avatar">
        {user.image ? <img src={user.image} alt="" /> : initialOf(displayName)}
      </div>
      <div className="settings-hero-body">
        <div className="settings-hero-name">{displayName}</div>
        {sub ? <div className="settings-hero-sub">{sub}</div> : null}
      </div>
      <button className="settings-hero-btn settings-hero-btn--ghost" onClick={onSignOut}><Message message={"Sign out"} /></button>
    </div>
  );
}
