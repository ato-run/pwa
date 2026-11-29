/**
 * Settings -> Administration -> Apps: every app on the installation, its owner,
 * the people who may use it, and the team (if any) it is shared with.
 *
 * Adding a member and removing one are the administrator's decisions; both are
 * reversible, so neither asks for a confirmation. The account to add is chosen
 * from the installation's own accounts — the API names people by their id, and
 * an administrator should not have to remember one.
 *
 * Sharing with a team is not offered here: a team and its apps are managed in
 * Settings -> Teams, the one place a team is managed. Whether an app is shared
 * with a team stays visible as a fact, and the team's name opens it there.
 */
import { useCallback, useEffect, useState } from "react";
import { t, useLocale } from "@/i18n/locale";
import { SettingsSection as SettingsGroup } from "@/components/settings/SettingsUI";
import { selfhostFailure } from "./selfhostApi";
import "./adminSettings.css";
import {
  addAppMember,
  listAccounts,
  listApps,
  removeAppMember,
  type AdminAccount,
  type AdminApp,
} from "./adminClient";

type Load =
  | { status: "loading" }
  | { status: "error" }
  | {
      status: "ready";
      apps: AdminApp[];
      accounts: AdminAccount[];
    };

export default function AdminAppsPanel({
  onOpenTeam,
}: {
  /** Opens one team in Settings -> Teams, the one place a team is managed. */
  onOpenTeam: (teamId: string) => void;
}) {
  useLocale();
  const [load, setLoad] = useState<Load>({ status: "loading" });
  const [failure, setFailure] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [memberChoice, setMemberChoice] = useState<Record<string, string>>({});

  const refresh = useCallback(async () => {
    setLoad({ status: "loading" });
    try {
      const [apps, accounts] = await Promise.all([listApps(), listAccounts()]);
      setLoad({ status: "ready", apps, accounts });
    } catch {
      setLoad({ status: "error" });
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  async function run(key: string, work: () => Promise<void>) {
    if (busy) return;
    setBusy(key);
    setFailure("");
    setNotice("");
    try {
      await work();
    } catch (cause) {
      setFailure(selfhostFailure(cause));
    } finally {
      setBusy(null);
    }
  }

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
        <span>{t("Couldn’t load apps.")}</span>
        <button type="button" className="settings-link" onClick={() => void refresh()}>
          {t("Try again")}
        </button>
      </div>
    );
  }

  const { apps, accounts } = load;

  return (
    <>
      {failure ? <p className="settings-error" role="alert">{t(failure)}</p> : null}
      {notice ? <p className="settings-success" role="status">{t(notice)}</p> : null}
      <SettingsGroup title={t("Apps")}>
        {apps.length === 0 ? (
          <p className="settings-action-row settings-action-desc">
            {t("No apps on this installation.")}
          </p>
        ) : null}
        {apps.map((app) => {
          const members = new Set([
            app.owner.id,
            ...app.members.map((member) => member.user_id),
          ]);
          const addable = accounts.filter((account) => !members.has(account.id));
          const chosenMember = memberChoice[app.instance_id] ?? "";
          const organization = app.organization;
          return (
            <div
              key={app.instance_id}
              className="settings-action-row settings-admin-app-row"
              data-admin-app={app.instance_id}
            >
              <div className="settings-admin-app-details">
                <div className="settings-action-title">{app.name}</div>
                <div className="settings-action-desc">
                  {t("Owner")}: {app.owner.email || app.owner.id}
                </div>
                <div className="settings-action-desc">
                  {t("Members")}:{" "}
                  {app.members.length
                    ? app.members
                        .map((member) => member.email || member.user_id)
                        .join(", ")
                    : t("No members besides the owner.")}
                </div>
                <div className="settings-action-desc">
                  {organization ? (
                    <button
                      type="button"
                      className="settings-link"
                      onClick={() => onOpenTeam(organization.id)}
                    >
                      {t("Shared with {{value0}}", { value0: organization.name })}
                    </button>
                  ) : (
                    t("Not shared with a team.")
                  )}
                </div>
              </div>
              <div className="section-actions settings-admin-app-actions">
                {app.members.map((member) => (
                  <button
                    key={member.user_id}
                    type="button"
                    className="settings-link"
                    disabled={busy !== null}
                    onClick={() =>
                      void run("remove:" + app.instance_id + ":" + member.user_id, async () => {
                        await removeAppMember(app.instance_id, member.user_id);
                        setNotice("Member removed.");
                        await refresh();
                      })
                    }
                  >{t("Remove")} {member.email || member.user_id}</button>
                ))}
                {addable.length ? (
                  <>
                    <select
                      className="settings-input"
                      aria-label={t("Add member to {{value0}}", { value0: app.name })}
                      value={chosenMember}
                      disabled={busy !== null}
                      onChange={(event) =>
                        setMemberChoice((current) => ({
                          ...current,
                          [app.instance_id]: event.target.value,
                        }))
                      }
                    >
                      <option value="">{t("Choose an account")}</option>
                      {addable.map((account) => (
                        <option key={account.id} value={account.id}>
                          {account.email}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      className="settings-link"
                      disabled={busy !== null || !chosenMember}
                      onClick={() =>
                        void run("add:" + app.instance_id, async () => {
                          await addAppMember(app.instance_id, chosenMember);
                          setMemberChoice((current) => ({
                            ...current,
                            [app.instance_id]: "",
                          }));
                          setNotice("Member added.");
                          await refresh();
                        })
                      }
                    >{t("Add member")}</button>
                  </>
                ) : null}
              </div>
            </div>
          );
        })}
      </SettingsGroup>
    </>
  );
}
