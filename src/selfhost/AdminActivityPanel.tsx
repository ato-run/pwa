/**
 * Settings -> Administration -> Activity: the host's recent administrator
 * actions.
 *
 * The entries are the API's own record — who acted, what, on what, and when.
 * The record's codes are shown as readable labels; a code this build does not
 * know keeps its code rather than inventing a meaning the installation does
 * not have. The target is named from the data the page already loaded (an
 * account's email, an app's name, a team's name), else its id.
 */
import { useCallback, useEffect } from "react";
import { useState } from "react";
import { t, useLocale } from "@/i18n/locale";
import { SettingsSection as SettingsGroup } from "@/components/settings/SettingsUI";
import {
  listAdminEvents,
  type AdminAccount,
  type AdminApp,
  type AdminEvent,
  type AdminOrganization,
} from "./adminClient";

type Load =
  | { status: "loading" }
  | { status: "error" }
  | { status: "ready"; events: AdminEvent[] };

/**
 * The administrator's actions as the sentence a person reads, keyed by the
 * API's event codes. An unknown code is shown as itself.
 */
export const ACTION_LABELS: Record<string, string> = {
  "user.create": "Created an account",
  "user.set_instructions": "Changed instructions",
  "user.issue_setup_code": "Issued a setup code",
  "user.invite": "Sent an invitation e-mail",
  "user.setup_code_used": "Used a setup code",
  "user.update_profile": "Changed an account",
  "user.suspend": "Suspended an account",
  "user.resume": "Resumed an account",
  "user.grant_admin": "Made an account an administrator",
  "user.revoke_admin": "Removed an administrator",
  "user.delete": "Deleted an account",
  "library.set_sources": "Changed additional sources",
  "organization.create": "Created a team",
  "organization.rename": "Renamed a team",
  "organization.add_member": "Added a member to a team",
  "organization.remove_member": "Removed a member from a team",
  "organization.set_member_role": "Changed a member's role",
  "instance.add_member": "Added an app member",
  "instance.remove_member": "Removed an app member",
  "instance.share_with_team": "Shared an app with a team",
  "instance.unshare": "Removed an app from a team",
};

/** What the record says happened, in the reader's language. */
export function actionLabel(action: string): string {
  return ACTION_LABELS[action] ? t(ACTION_LABELS[action]) : action;
}

/** The data the page already holds, enough to name what an entry is about. */
export type ActivityContext = {
  accounts: AdminAccount[];
  apps: AdminApp[];
  organizations: AdminOrganization[];
};

/** The account, app or team an entry is about, else the id the record kept. */
export function targetLabel(event: AdminEvent, context: ActivityContext): string {
  if (event.target_kind === "user") {
    return (
      context.accounts.find((account) => account.id === event.target_id)?.email ||
      event.target_id
    );
  }
  if (event.target_kind === "instance" || event.target_kind === "app") {
    return (
      context.apps.find((app) => app.instance_id === event.target_id)?.name ||
      event.target_id
    );
  }
  if (
    event.target_kind === "organization" ||
    event.target_kind === "team"
  ) {
    return (
      context.organizations.find(
        (organization) => organization.id === event.target_id,
      )?.name || event.target_id
    );
  }
  return event.target_id;
}

function when(value: string | null, locale: string): string {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString(locale);
}

export default function AdminActivityPanel({
  accounts,
  apps,
  organizations,
}: ActivityContext) {
  const locale = useLocale();
  const [load, setLoad] = useState<Load>({ status: "loading" });

  const refresh = useCallback(async () => {
    setLoad({ status: "loading" });
    try {
      setLoad({ status: "ready", events: await listAdminEvents(50) });
    } catch {
      setLoad({ status: "error" });
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  if (load.status === "loading") {
    return (
      <p className="settings-action-row settings-action-desc--pad" role="status">
        {t("Loading…")}
      </p>
    );
  }
  if (load.status === "error") {
    return (
      <div className="settings-error" role="alert">
        <span>{t("Couldn’t load activity.")}</span>
        <button type="button" className="settings-link" onClick={() => void refresh()}>
          {t("Try again")}
        </button>
      </div>
    );
  }

  const context: ActivityContext = { accounts, apps, organizations };

  return (
    <SettingsGroup title={t("Activity")}>
      {load.events.length === 0 ? (
        <p className="settings-action-row settings-action-desc">
          {t("No administrator activity yet.")}
        </p>
      ) : null}
      {load.events.map((event) => (
        <div key={event.id} className="settings-action-row" data-admin-event={event.id}>
          <div>
            {/* No actor means the host's own CLI, not a background process. */}
            <div className="settings-action-title">
              {event.actor?.email || t("Host CLI")}
            </div>
            <div className="settings-action-desc">
              {actionLabel(event.action)} · {targetLabel(event, context)}
            </div>
          </div>
          <div className="settings-action-desc">{when(event.created_at, locale)}</div>
        </div>
      ))}
    </SettingsGroup>
  );
}
