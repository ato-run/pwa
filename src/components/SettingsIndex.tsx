import { t, useLocale } from "@/i18n/locale";
import type { AccountAuthState } from "../auth/accountTypes";
import type { SignInInitiationResult } from "../auth/accountCallback";
import AccountStatus from "./AccountStatus";
import {
  isSettingsSectionOffered,
  SETTINGS_SECTIONS,
  SETTINGS_SECTION_META,
  type SettingsSection,
} from "./settingsSections";
import {
  SettingsPage,
  SettingNavigationRow,
  useSettingsResource,
  type AsyncValue,
} from "./settings/SettingsUI";
import { SETTINGS_ICONS } from "./settings/SettingsLayout";
import { fetchAccountSessions } from "../api/accountSessionsClient";
import LanguageSelect from "@/i18n/LanguageSelect";
import { hasCapability } from "@/app/connection";
import { useExtensions } from "@/app/extensions/registry";
interface SettingsIndexProps {
  accountState: AccountAuthState;
  onAccountSignIn: () => Promise<SignInInitiationResult>;
  onAccountSignOut: () => void;
  onAccountSignedIn: (state: AccountAuthState) => void;
  onOpenSection: (section: SettingsSection) => void;
}
export function settingsSummary<T>(state: AsyncValue<T>, format: (value: T) => string) {
  return state.status === "ready"
    ? format(state.data)
    : state.status === "error"
      ? t("Couldn’t load")
      : t("Loading…");
}
export default function SettingsIndex(props: SettingsIndexProps) {
  useLocale();
  const signedIn = props.accountState.status === "signed_in";
  const identity =
    props.accountState.status === "signed_in"
      ? props.accountState.session.user
      : null;
  const { settings } = useExtensions();
  const listsDevices = hasCapability("account_sessions");
  const devices = useSettingsResource(fetchAccountSessions, signedIn && listsDevices);
  // A distribution's sections bring their own summaries.
  const registered = settings.useSectionSummaries?.(signedIn) ?? {};
  const values: Partial<Record<SettingsSection, string>> = {
    profile: identity?.email || t("Your account"),
    security: listsDevices
      ? settingsSummary(
          devices.state,
          (v) => t(v.length === 1 ? "{{value0}} device" : "{{value0}} devices", { value0: v.length }),
        )
      : "",
    ...registered,
  };
  const sections = SETTINGS_SECTIONS.filter(
    (section) =>
      isSettingsSectionOffered(section, settings.sections) &&
      (settings.sectionOffered?.(section, {
        accountState: props.accountState,
      }) ??
        true),
  );
  return (
    <SettingsPage title={t("Settings")}>
      {/* A signed-in person changes the language from the account menu in the
          header; only a signed-out visitor, who has no account menu, needs it here. */}
      {signedIn ? null : <LanguageSelect />}
      {signedIn ? (
        <>
          <div className="settings-overview-identity">
            <span className="settings-avatar">
              {identity?.image ? (
                <img src={identity.image} alt="" />
              ) : (
                (identity?.name || identity?.email || "A").charAt(0)
              )}
            </span>
            <div>
              <strong>{identity?.name || t("Your account")}</strong>
              <span>{identity?.email}</span>
            </div>
          </div>
          <div className="settings-index-list">
            {sections.map((section) => {
              const Icon = SETTINGS_ICONS[section];
              return (
                <div key={section}>
                  <SettingNavigationRow
                    title={t(SETTINGS_SECTION_META[section].title)}
                    description={t(SETTINGS_SECTION_META[section].desc)}
                    value={values[section] ?? ""}
                    icon={<Icon size={20} />}
                    onClick={() => props.onOpenSection(section)}
                  />
                </div>
              );
            })}
          </div>
        </>
      ) : (
        <AccountStatus
          accountState={props.accountState}
          onSignIn={props.onAccountSignIn}
          onSignOut={props.onAccountSignOut}
          onAccountSignedIn={props.onAccountSignedIn}
        />
      )}
    </SettingsPage>
  );
}
