import { t, useLocale } from "@/i18n/locale";
import { Message } from "@/i18n/Message";
import { SettingsPage, SettingField, SettingsSection as SettingsGroup } from "./settings/SettingsUI";
import AccountDataActions from "./settings/AccountDataActions";
import type { AccountAuthState } from "../auth/accountTypes";
import type { CloudUsage } from "../api/runs";
import AccountSessionsList from "./AccountSessionsList";
import LoginMethodsList from "./LoginMethodsList";
import SettingsProfile from "./SettingsProfile";
import AccountImageEditor from "./settings/AccountImageEditor";
import { hasCapability } from "@/app/connection";
import { useExtensions } from "@/app/extensions/registry";
import {
  SETTINGS_SECTION_META,
  type SettingsSection,
} from "./settingsSections";

interface SettingsSectionPageProps {
  section: SettingsSection;
  accountState: AccountAuthState;
  /**
   * Lazily loads the account's monthly cloud usage (PERCENTAGE only, never raw
   * credits) — only fetched while viewing the Billing section. Mock-first +
   * resolving null or rejecting renders a retryable error. Omit to hide usage.
   */
  loadCloudUsage?: () => Promise<CloudUsage | null>;
  /** Bubbles a saved display name, email or picture up so the shell's identity refreshes. */
  onAccountChanged?: () => void;
  onBack: () => void;
  onSignOut?: () => void;
  onDeleted?: () => void;
  navigate?: (path: string) => void;
}

/**
 * `/settings/:section` — one concern per page. Profile is who you appear to
 * be, Sign-in & security is how you prove who you are, Connections is what
 * external services this account may use, and Billing is what Ato service it
 * may consume. Nothing belongs in two of them.
 */
export default function SettingsSectionPage({
  section,
  accountState,
  loadCloudUsage,
  onAccountChanged,
  onBack,
  onSignOut,
  onDeleted,
  navigate,
}: SettingsSectionPageProps) {
  useLocale();
  const { settings } = useExtensions();
  // A distribution's own section (billing, compute, connected AI, …).
  const registered = settings.renderSection?.({
    section,
    accountState,
    loadCloudUsage,
    navigate,
  });
  return (
    <SettingsPage
      title={t(SETTINGS_SECTION_META[section].title)}
      description={t(SETTINGS_SECTION_META[section].desc)}
      onBack={onBack}
    >
      {section === "profile" && hasCapability("account_profile_edit") ? (
        <SettingsProfile
          accountState={accountState}
          onNameSaved={onAccountChanged}
        />
      ) : null}
      {/* Without a profile API the account is shown as the session reports it.
          A connection that serves the account picture but not the display name
          still gets the hosted editor, so the person can change their picture. */}
      {section === "profile" && !hasCapability("account_profile_edit") && accountState.status === "signed_in" ? (
        <SettingsGroup title={t("Profile")}>
          {hasCapability("account_image") ? (
            <AccountImageEditor
              image={accountState.session.user.image}
              name={
                accountState.session.user.name ||
                accountState.session.user.email ||
                "A"
              }
              onChanged={() => onAccountChanged?.()}
            />
          ) : null}
          {accountState.session.user.name ? (
            <SettingField label={t("Display name")}>
              <span>{accountState.session.user.name}</span>
            </SettingField>
          ) : null}
          <SettingField label={t("Email")}>
            <span>{accountState.session.user.email}</span>
          </SettingField>
        </SettingsGroup>
      ) : null}

      {section === "profile" && accountState.status === "signed_in" && (
        <>
          {hasCapability("account_data") ? (
            <AccountDataActions
              email={accountState.session.user.email || ""}
              onDeleted={onDeleted ?? (() => {})}
            />
          ) : null}
          <button
            type="button"
            className="settings-link settings-signout"
            onClick={onSignOut}
          ><Message message={"Sign out of this account"} /></button>
        </>
      )}

      {section === "security" ? (
        <>
          {hasCapability("account_login_methods") ? <LoginMethodsList accountState={accountState} /> : null}
          {hasCapability("account_sessions") ? <AccountSessionsList accountState={accountState} /> : null}
        </>
      ) : null}

      {registered}
    </SettingsPage>
  );
}
