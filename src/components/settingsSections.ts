/** Shared route metadata for Settings overview and navigation. */
import { hasCapability } from "@/app/connection";
import { isTransfersEnabled } from "@/config/featureFlags";
export const SETTINGS_SECTIONS = [
  "profile",
  "security",
  "permissions",
  "connections",
  "embeds",
  "data",
  "transfer",
  "compute",
  "billing",
  "teams",
  "admin",
  "runners",
] as const;
export type SettingsSection = (typeof SETTINGS_SECTIONS)[number];
/**
 * The sections every distribution has. The others are a distribution's own
 * (registered through the extension set); the display order is always
 * `SETTINGS_SECTIONS`.
 */
export const CORE_SETTINGS_SECTIONS: readonly SettingsSection[] = ["profile", "security"];
export const SETTINGS_SECTION_META: Record<
  SettingsSection,
  { title: string; desc: string }
> = {
  profile: { title: "Account", desc: "Your profile and account information." },
  security: {
    title: "Sign-in & security",
    desc: "Sign-in methods, passkeys and active devices.",
  },
  permissions: {
    title: "App permissions",
    desc: "What connected AI can do with each app.",
  },
  connections: {
    title: "Connected AI",
    desc: "AI connections and external services.",
  },
  embeds: { title: "Embedding", desc: "" },
  data: {
    title: "Data & storage",
    desc: "Your saved app data and storage usage.",
  },
  transfer: {
    title: "Transfer & backup",
    desc: "Copy or restore Personal Apps and their data.",
  },
  compute: {
    title: "Compute",
    desc: "Managed compute for apps that cannot run directly in your browser.",
  },
  billing: {
    title: "Plan & billing",
    desc: "Your plan, app access and billing.",
  },
  teams: {
    title: "Teams",
    desc: "Teams you own or administer.",
  },
  admin: {
    // "Accounts" read as the person's own Account row; this section is the
    // host administrator's, so it names the role, not the list inside it.
    title: "Administration",
    desc: "People, apps and recent activity on this host.",
  },
  runners: {
    // The host administrator's execution devices. A distribution registers
    // the section; the hosted web does not, so its settings are unchanged.
    title: "Execution environments",
    desc: "Manage the runners that host your apps.",
  },
};
// Preserve the historical account URL: it previously contained sign-in settings.
const SETTINGS_SECTION_ALIASES: Record<string, SettingsSection> = {
  account: "security",
};
export function isSettingsSection(value: string): value is SettingsSection {
  return (SETTINGS_SECTIONS as readonly string[]).includes(value);
}
export function resolveSettingsSection(value: string): SettingsSection | null {
  return isSettingsSection(value)
    ? value
    : (SETTINGS_SECTION_ALIASES[value] ?? null);
}

/** Whether the connected API serves anything the section shows. */
export function isSettingsSectionAvailable(section: SettingsSection): boolean {
  if (section === "transfer") return isTransfersEnabled();
  if (section === "security")
    return (
      hasCapability("account_login_methods") ||
      hasCapability("account_sessions") ||
      hasCapability("account_passkeys")
    );
  return true;
}

/** Core sections plus the installed distribution's, where the API serves them. */
export function isSettingsSectionOffered(
  section: SettingsSection,
  registered: readonly SettingsSection[],
): boolean {
  return (
    (CORE_SETTINGS_SECTIONS.includes(section) || registered.includes(section)) &&
    isSettingsSectionAvailable(section)
  );
}
