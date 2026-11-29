/**
 * One team's settings, at /settings/teams/:id: the sub-path of Settings -> Teams.
 *
 * A team is an organization on this installation. Any member reads it; its
 * owners and admins change its name, roster, which of their apps are shared
 * with it, and each member's account on those apps. A plain member sees the
 * same facts without the controls: the API refuses them anyway, and offering
 * a button that always fails would be worse than showing the team as it is.
 *
 * This is the one place a team is managed. The section's list is one step back
 * (Settings -> Teams), and the Library's team heading and the administrator's
 * facts link here too. Not in the header: the header has the same structure on
 * every route.
 */
import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type FormEvent,
} from "react";
import { t, useLocale } from "@/i18n/locale";
import type { AccountSession } from "@/auth/accountTypes";
import {
  SettingsPage,
  SettingsSection as SettingsGroup,
} from "@/components/settings/SettingsUI";
import {
  adoptMyAppsUser,
  refreshMyApps,
  useMyApps,
} from "@/components/personal-apps/myAppsStore";
import { selfhostFailure } from "./selfhostApi";
import "./teamSettings.css";
import {
  addTeamMember,
  canManageTeam,
  clearTeamAppAccount,
  isTeamRole,
  listTeamAppAccounts,
  readTeam,
  removeTeamMember,
  renameTeam,
  setTeamAppAccount,
  setTeamMemberRole,
  shareTeamApp,
  TEAM_ROLES,
  TEAMS_SETTINGS_PATH,
  unshareTeamApp,
  type TeamApp,
  type TeamAppAccount,
  type TeamMember,
  type TeamRole,
  type TeamView,
} from "./teamClient";

type Load =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; team: TeamView };

/** How a role reads to a person. */
function roleLabel(role: TeamRole): string {
  return role === "owner" ? "Owner" : role === "admin" ? "Admin" : "Member";
}

/** The roles this viewer may give: owner only an owner's decision. */
function assignableRoles(viewer: TeamRole | null): TeamRole[] {
  return viewer === "owner" ? ["member", "admin", "owner"] : ["member", "admin"];
}

function displayName(member: TeamMember): string {
  return member.name || member.email || member.user_id;
}

/** The letter the roster shows when the host sends no picture. */
function initialOf(member: TeamMember): string {
  return displayName(member).charAt(0).toUpperCase();
}

/**
 * The members' accounts on one shared app, loaded when a manager opens it.
 *
 * The API sets an account only when none is linked (a change is a clear and a
 * set, two audited acts), so a linked row offers Clear and an unlinked row
 * offers an input and Set.
 */
function AppAccountsPanel({
  teamId,
  app,
}: {
  teamId: string;
  app: TeamApp;
}) {
  useLocale();
  const [state, setState] = useState<
    | { status: "loading" }
    | { status: "error"; message: string }
    | { status: "ready"; rows: TeamAppAccount[] }
  >({ status: "loading" });
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [busyUser, setBusyUser] = useState<string | null>(null);
  const [failure, setFailure] = useState("");

  const load = useCallback(async () => {
    setState({ status: "loading" });
    try {
      setState({
        status: "ready",
        rows: await listTeamAppAccounts(teamId, app.instance_id),
      });
    } catch (cause) {
      setState({ status: "error", message: selfhostFailure(cause) });
    }
  }, [teamId, app.instance_id]);

  useEffect(() => {
    void load();
  }, [load]);

  async function run(userId: string, work: () => Promise<void>) {
    if (busyUser) return;
    setBusyUser(userId);
    setFailure("");
    try {
      await work();
      await load();
    } catch (cause) {
      setFailure(selfhostFailure(cause));
    } finally {
      setBusyUser(null);
    }
  }

  if (state.status === "loading") {
    return (
      <p className="settings-action-row settings-action-desc--pad" role="status">
        {t("Loading app accounts…")}
      </p>
    );
  }
  if (state.status === "error") {
    return (
      <div className="settings-error" role="alert">
        <span>{t(state.message)}</span>
        <button type="button" className="settings-link" onClick={() => void load()}>
          {t("Try again")}
        </button>
      </div>
    );
  }

  return (
    <div className="settings-accounts" data-app={app.instance_id}>
      {failure ? <p className="settings-error" role="alert">{t(failure)}</p> : null}
      {state.rows.length === 0 ? (
        <p className="settings-action-row settings-action-desc">
          {t("This team has no members to set an account for.")}
        </p>
      ) : null}
      {state.rows.map((row) => (
        <div key={row.user_id} className="settings-action-row">
          <div>
            <div className="settings-action-title">{row.email || row.user_id}</div>
            {row.account ? (
              <div className="settings-action-desc">
                {t("App account")}: <code className="settings-code">{row.account}</code>
              </div>
            ) : (
              <div className="settings-action-desc">{t("No app account set.")}</div>
            )}
          </div>
          {row.account ? (
            <div className="section-actions">
              <button
                type="button"
                className="settings-link"
                disabled={busyUser !== null}
                onClick={() =>
                  void run(row.user_id, () =>
                    clearTeamAppAccount(teamId, app.instance_id, row.user_id),
                  )
                }
              >{t("Clear")}</button>
            </div>
          ) : (
            <form
              className="settings-inline-actions"
              onSubmit={(event: FormEvent<HTMLFormElement>) => {
                event.preventDefault();
                const account = (drafts[row.user_id] ?? "").trim();
                if (!account) return;
                void run(row.user_id, () =>
                  setTeamAppAccount(teamId, app.instance_id, row.user_id, account),
                );
              }}
            >
              <input
                className="settings-input"
                aria-label={t("App account for {{value0}}", { value0: row.email || row.user_id })}
                value={drafts[row.user_id] ?? ""}
                disabled={busyUser !== null}
                onChange={(event) =>
                  setDrafts((current) => ({
                    ...current,
                    [row.user_id]: event.target.value,
                  }))
                }
              />
              <button
                type="submit"
                className="settings-button"
                disabled={busyUser !== null || !(drafts[row.user_id] ?? "").trim()}
              >{t("Set account")}</button>
            </form>
          )}
        </div>
      ))}
    </div>
  );
}

export default function TeamSettingsPage({
  teamId,
  session,
  onNavigate,
}: {
  teamId: string;
  session: AccountSession;
  onNavigate: (route: string) => void;
}) {
  useLocale();
  const [load, setLoad] = useState<Load>({ status: "loading" });
  const [busy, setBusy] = useState<string | null>(null);
  const [failure, setFailure] = useState("");
  const [notice, setNotice] = useState("");
  const [nameDraft, setNameDraft] = useState("");
  const [newEmail, setNewEmail] = useState("");
  const [newRole, setNewRole] = useState<TeamRole>("member");
  const [removing, setRemoving] = useState<TeamMember | null>(null);
  const [unsharing, setUnsharing] = useState<TeamApp | null>(null);
  const [accountsFor, setAccountsFor] = useState<string | null>(null);
  const [shareId, setShareId] = useState("");
  const cache = useMyApps();

  const refresh = useCallback(async () => {
    setLoad({ status: "loading" });
    try {
      const team = await readTeam(teamId);
      setNameDraft(team.name);
      setLoad({ status: "ready", team });
    } catch (cause) {
      setLoad({ status: "error", message: selfhostFailure(cause) });
    }
  }, [teamId]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  // The apps this person owns, for sharing: the Library's own listing is the
  // authority on ownership, so the screen reads the same cache the Library
  // paints from rather than inventing a second source.
  useEffect(() => {
    adoptMyAppsUser(session.user.id);
    void refreshMyApps();
  }, [session.user.id]);

  const team = load.status === "ready" ? load.team : null;
  const manager = team !== null && canManageTeam(team);
  const ownedApps = useMemo(
    () => (cache.instances ?? []).filter((instance) => instance.role === "owner"),
    [cache.instances],
  );
  const shareable = useMemo(() => {
    if (!team) return [];
    const shared = new Set(team.apps.map((app) => app.instance_id));
    return ownedApps.filter((instance) => !shared.has(instance.instance_id));
  }, [ownedApps, team]);

  async function mutate(
    key: string,
    work: () => Promise<TeamView | void>,
    options: { reload?: boolean; done?: string } = {},
  ) {
    if (busy) return;
    setBusy(key);
    setFailure("");
    setNotice("");
    try {
      const result = await work();
      if (result) {
        setLoad({ status: "ready", team: result });
        setNameDraft(result.name);
      } else if (options.reload) {
        const next = await readTeam(teamId);
        setLoad({ status: "ready", team: next });
        setNameDraft(next.name);
      }
      if (options.done) setNotice(options.done);
    } catch (cause) {
      setFailure(selfhostFailure(cause));
    } finally {
      setBusy(null);
    }
  }

  if (load.status === "loading") {
    return (
      <SettingsPage title={t("Team settings")} onBack={() => onNavigate(TEAMS_SETTINGS_PATH)} backLabel="Teams">
        <p className="settings-action-row settings-action-desc--pad" role="status">
          {t("Loading team…")}
        </p>
      </SettingsPage>
    );
  }
  if (load.status === "error" || !team) {
    return (
      <SettingsPage title={t("Team settings")} onBack={() => onNavigate(TEAMS_SETTINGS_PATH)} backLabel="Teams">
        <div className="settings-error" role="alert">
          <span>{t(load.status === "error" ? load.message : "This team could not be found, or you are not a member of it.")}</span>
          <button type="button" className="settings-link" onClick={() => void refresh()}>
            {t("Try again")}
          </button>
        </div>
      </SettingsPage>
    );
  }

  const roles = assignableRoles(team.my_role);
  const nameDirty = nameDraft.trim() !== "" && nameDraft.trim() !== team.name;

  return (
    <SettingsPage
      title={team.name}
      onBack={() => onNavigate(TEAMS_SETTINGS_PATH)}
      backLabel="Teams"
    >
      {failure ? <p className="settings-error" role="alert">{t(failure)}</p> : null}
      {notice ? <p className="settings-success" role="status">{t(notice)}</p> : null}
      {!manager ? (
        <p className="settings-hint">{t("Only this team’s owners and admins can manage it.")}</p>
      ) : null}

      <SettingsGroup title={t("Team name")}>
        {manager ? (
          <form
            className="settings-inline-actions"
            onSubmit={(event: FormEvent<HTMLFormElement>) => {
              event.preventDefault();
              const name = nameDraft.trim();
              if (!name) return;
              void mutate("rename", () => renameTeam(teamId, name), {
                done: "Team name saved.",
              });
            }}
          >
            <input
              className="settings-input"
              aria-label={t("Team name")}
              value={nameDraft}
              disabled={busy !== null}
              onChange={(event) => setNameDraft(event.target.value)}
            />
            <button
              type="submit"
              className="settings-button settings-button--primary"
              disabled={busy !== null || !nameDirty}
            >{busy === "rename" ? t("Saving…") : t("Save")}</button>
          </form>
        ) : (
          <div className="settings-action-row">
            <div className="settings-action-title">{team.name}</div>
          </div>
        )}
      </SettingsGroup>

      <SettingsGroup title={t("Members")}>
        {team.members.length === 0 ? (
          <p className="settings-action-row settings-action-desc">
            {t("This team has no members.")}
          </p>
        ) : null}
        {team.members.map((member) => {
          const owner = member.role === "owner";
          // Giving or taking ownership is an owner's decision; an admin sees
          // the owner row and changes nothing on it.
          const controls = manager && (!owner || team.my_role === "owner");
          return (
            <div key={member.user_id} className="settings-action-row">
              <div className="settings-member">
                <span className="settings-member-avatar" aria-hidden="true">
                  {member.image ? (
                    <img src={member.image} alt="" />
                  ) : (
                    initialOf(member)
                  )}
                </span>
                <div className="settings-member-details">
                  <div className="settings-action-title">{displayName(member)}</div>
                  {member.email && member.name ? (
                    <div className="settings-action-desc">{member.email}</div>
                  ) : null}
                  <div className="settings-action-desc">{t(roleLabel(member.role))}</div>
                </div>
              </div>
              {manager ? (
                <div className="section-actions">
                  {controls ? (
                    <select
                      className="settings-input"
                      aria-label={t("Role for {{value0}}", { value0: displayName(member) })}
                      value={member.role}
                      disabled={busy !== null}
                      onChange={(event) => {
                        const role = event.target.value;
                        if (!isTeamRole(role) || role === member.role) return;
                        void mutate(
                          "role:" + member.user_id,
                          () => setTeamMemberRole(teamId, member.user_id, role),
                          { done: "Member role saved." },
                        );
                      }}
                    >
                      {TEAM_ROLES.filter((role) => role === member.role || roles.includes(role)).map((role) => (
                        <option key={role} value={role}>{t(roleLabel(role))}</option>
                      ))}
                    </select>
                  ) : (
                    <span className="settings-action-desc">{t("Only an owner can change an owner.")}</span>
                  )}
                  {removing?.user_id === member.user_id ? (
                    <>
                      <span className="settings-action-desc">
                        {t("They lose access to this team’s apps. This cannot be undone.")}
                      </span>
                      <button
                        type="button"
                        className="settings-button settings-button--danger"
                        disabled={busy !== null}
                        onClick={() =>
                          void mutate(
                            "remove:" + member.user_id,
                            async () => {
                              await removeTeamMember(teamId, member.user_id);
                              setRemoving(null);
                            },
                            { reload: true, done: "Member removed." },
                          )
                        }
                      >{t("Remove member")}</button>
                      <button
                        type="button"
                        className="settings-button"
                        disabled={busy !== null}
                        onClick={() => setRemoving(null)}
                      >{t("Cancel")}</button>
                    </>
                  ) : (
                    <button
                      type="button"
                      className="settings-link"
                      disabled={busy !== null || !controls}
                      onClick={() => setRemoving(member)}
                    >{t("Remove")}</button>
                  )}
                </div>
              ) : null}
            </div>
          );
        })}
        {manager ? (
          <form
            className="settings-inline-actions"
            onSubmit={(event: FormEvent<HTMLFormElement>) => {
              event.preventDefault();
              const email = newEmail.trim();
              if (!email) return;
              void mutate(
                "add-member",
                async () => {
                  const next = await addTeamMember(teamId, email, newRole);
                  setNewEmail("");
                  return next;
                },
                { done: "Member added." },
              );
            }}
          >
            <input
              className="settings-input"
              type="email"
              aria-label={t("Email address")}
              value={newEmail}
              disabled={busy !== null}
              autoComplete="off"
              onChange={(event) => setNewEmail(event.target.value)}
            />
            <select
              className="settings-input"
              aria-label={t("Role")}
              value={newRole}
              disabled={busy !== null}
              onChange={(event) => {
                const role = event.target.value;
                if (isTeamRole(role) && roles.includes(role)) setNewRole(role);
              }}
            >
              {roles.map((role) => (
                <option key={role} value={role}>{t(roleLabel(role))}</option>
              ))}
            </select>
            <button
              type="submit"
              className="settings-button settings-button--primary"
              disabled={busy !== null || !newEmail.trim()}
            >{busy === "add-member" ? t("Adding…") : t("Add member")}</button>
          </form>
        ) : null}
      </SettingsGroup>

      <SettingsGroup title={t("Apps")}>
        {team.apps.length === 0 ? (
          <p className="settings-action-row settings-action-desc">
            {t("No apps are shared with this team.")}
          </p>
        ) : null}
        {team.apps.map((app) => (
          <div key={app.instance_id}>
            <div className="settings-action-row">
              <div className="settings-action-title">{app.name}</div>
              {manager ? (
                <div className="section-actions">
                  <button
                    type="button"
                    className="settings-link"
                    onClick={() => {
                      setAccountsFor((current) =>
                        current === app.instance_id ? null : app.instance_id,
                      );
                    }}
                  >{accountsFor === app.instance_id ? t("Hide accounts") : t("Accounts")}</button>
                  {unsharing?.instance_id === app.instance_id ? (
                    <>
                      <span className="settings-action-desc">
                        {t("Members lose access to this app through the team.")}
                      </span>
                      <button
                        type="button"
                        className="settings-button settings-button--danger"
                        disabled={busy !== null}
                        onClick={() =>
                          void mutate(
                            "unshare:" + app.instance_id,
                            async () => {
                              await unshareTeamApp(teamId, app.instance_id);
                              setUnsharing(null);
                            },
                            { reload: true, done: "App removed from the team." },
                          )
                        }
                      >{t("Unshare")}</button>
                      <button
                        type="button"
                        className="settings-button"
                        disabled={busy !== null}
                        onClick={() => setUnsharing(null)}
                      >{t("Cancel")}</button>
                    </>
                  ) : (
                    <button
                      type="button"
                      className="settings-link"
                      disabled={busy !== null}
                      onClick={() => setUnsharing(app)}
                    >{t("Unshare")}</button>
                  )}
                </div>
              ) : null}
            </div>
            {manager && accountsFor === app.instance_id ? (
              <AppAccountsPanel teamId={teamId} app={app} />
            ) : null}
          </div>
        ))}
        {manager ? (
          shareable.length > 0 ? (
            <form
              className="settings-inline-actions"
              onSubmit={(event: FormEvent<HTMLFormElement>) => {
                event.preventDefault();
                const instanceId = shareId || shareable[0]?.instance_id || "";
                if (!instanceId) return;
                void mutate(
                  "share",
                  async () => {
                    const next = await shareTeamApp(teamId, instanceId);
                    setShareId("");
                    return next;
                  },
                  { done: "App shared with the team." },
                );
              }}
            >
              <select
                className="settings-input"
                aria-label={t("App to share")}
                value={shareId}
                disabled={busy !== null}
                onChange={(event) => setShareId(event.target.value)}
              >
                <option value="">{t("Choose an app you own")}</option>
                {shareable.map((instance) => (
                  <option key={instance.instance_id} value={instance.instance_id}>
                    {instance.display_name}
                  </option>
                ))}
              </select>
              <button
                type="submit"
                className="settings-button settings-button--primary"
                disabled={busy !== null || !(shareId || shareable[0]?.instance_id)}
              >{busy === "share" ? t("Sharing…") : t("Share with team")}</button>
            </form>
          ) : (
            <p className="settings-action-row settings-action-desc">
              {t("You don’t own an app you can share with this team.")}
            </p>
          )
        ) : null}
      </SettingsGroup>
    </SettingsPage>
  );
}
