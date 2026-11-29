/**
 * The team management API, rooted at /v1/selfhost/teams/:teamId.
 *
 * Any member reads the team (its name, roster and shared apps); owners and
 * admins change it. The API re-reads the caller's current member row on every
 * request, so a role change takes effect on the next one — the screen reloads
 * the team after each change rather than guessing.
 */
import {
  arrayOf,
  recordOf,
  selfhostRequest,
  textOf,
  type RequestOptions,
} from "./selfhostApi";

export const TEAM_ROLES = ["owner", "admin", "member"] as const;
export type TeamRole = (typeof TEAM_ROLES)[number];

export function isTeamRole(value: unknown): value is TeamRole {
  return typeof value === "string" && (TEAM_ROLES as readonly string[]).includes(value);
}

export interface TeamMember {
  user_id: string;
  email: string | null;
  name: string | null;
  /** The member's account picture, when the host sends one. */
  image: string | null;
  role: TeamRole;
}

export interface TeamApp {
  instance_id: string;
  name: string;
  owner_user_id: string;
}

export interface TeamView {
  id: string;
  name: string;
  /** The viewer's own role; null for a host administrator who is not a member. */
  my_role: TeamRole | null;
  members: TeamMember[];
  apps: TeamApp[];
}

/** One member's account on one shared app; null until a manager sets it. */
export interface TeamAppAccount {
  user_id: string;
  email: string;
  account: string | null;
}

/** The viewer manages the team: owner or admin. A host administrator is not a
 *  team member, so this is only the team's own roles. */
export function canManageTeam(team: TeamView): boolean {
  return team.my_role === "owner" || team.my_role === "admin";
}

function normalizeRole(value: unknown): TeamRole {
  return isTeamRole(value) ? value : "member";
}

function requireId(value: unknown): string {
  return textOf(value) ?? "";
}

export function normalizeTeamView(payload: unknown): TeamView {
  const body = recordOf(payload);
  const team = recordOf(body.team);
  return {
    id: requireId(team.id),
    name: requireId(team.name),
    my_role: isTeamRole(team.my_role) ? team.my_role : null,
    members: arrayOf(team.members)
      .map(recordOf)
      .filter((member) => textOf(member.user_id) !== null)
      .map((member) => ({
        user_id: requireId(member.user_id),
        email: textOf(member.email),
        name: textOf(member.name),
        image: textOf(member.image),
        role: normalizeRole(member.role),
      })),
    apps: arrayOf(team.apps)
      .map(recordOf)
      .filter((app) => textOf(app.instance_id) !== null)
      .map((app) => ({
        instance_id: requireId(app.instance_id),
        name: requireId(app.name),
        owner_user_id: requireId(app.owner_user_id),
      })),
  };
}

export function teamPath(teamId: string): string {
  return "/v1/selfhost/teams/" + encodeURIComponent(teamId);
}

/**
 * Settings -> Teams: the one place a team is managed. The section's own page is
 * the list of teams this person manages, and one team is a sub-path of it, so
 * the screen is drawn inside the settings layout rather than as a page of its
 * own. A click inside the app must stay a route: the API path above is a
 * request, and a page load of it answers "page not found".
 */
export const TEAMS_SETTINGS_PATH = "/settings/teams";

export function teamSettingsPath(teamId: string): string {
  return TEAMS_SETTINGS_PATH + "/" + encodeURIComponent(teamId);
}

export async function readTeam(
  teamId: string,
  options: RequestOptions = {},
): Promise<TeamView> {
  return normalizeTeamView(await selfhostRequest(teamPath(teamId), options));
}

export async function renameTeam(
  teamId: string,
  name: string,
): Promise<TeamView> {
  return normalizeTeamView(
    await selfhostRequest(teamPath(teamId), {
      method: "PATCH",
      body: { name },
    }),
  );
}

export async function addTeamMember(
  teamId: string,
  email: string,
  role: TeamRole,
): Promise<TeamView> {
  return normalizeTeamView(
    await selfhostRequest(teamPath(teamId) + "/members", {
      method: "POST",
      body: { email, role },
    }),
  );
}

export async function setTeamMemberRole(
  teamId: string,
  userId: string,
  role: TeamRole,
): Promise<TeamView> {
  return normalizeTeamView(
    await selfhostRequest(
      teamPath(teamId) + "/members/" + encodeURIComponent(userId),
      { method: "PATCH", body: { role } },
    ),
  );
}

export async function removeTeamMember(
  teamId: string,
  userId: string,
): Promise<void> {
  await selfhostRequest(
    teamPath(teamId) + "/members/" + encodeURIComponent(userId),
    { method: "DELETE" },
  );
}

export async function shareTeamApp(
  teamId: string,
  instanceId: string,
): Promise<TeamView> {
  return normalizeTeamView(
    await selfhostRequest(
      teamPath(teamId) + "/apps/" + encodeURIComponent(instanceId),
      { method: "PUT" },
    ),
  );
}

export async function unshareTeamApp(
  teamId: string,
  instanceId: string,
): Promise<void> {
  await selfhostRequest(
    teamPath(teamId) + "/apps/" + encodeURIComponent(instanceId),
    { method: "DELETE" },
  );
}

/** Every current member's account on one shared app (managers only). */
export async function listTeamAppAccounts(
  teamId: string,
  instanceId: string,
  options: RequestOptions = {},
): Promise<TeamAppAccount[]> {
  const body = recordOf(
    await selfhostRequest(
      teamPath(teamId) + "/apps/" + encodeURIComponent(instanceId) + "/accounts",
      options,
    ),
  );
  return arrayOf(body.accounts)
    .map(recordOf)
    .filter((row) => textOf(row.user_id) !== null)
    .map((row) => ({
      user_id: requireId(row.user_id),
      email: textOf(row.email) ?? "",
      account: textOf(row.account),
    }));
}

export async function setTeamAppAccount(
  teamId: string,
  instanceId: string,
  userId: string,
  account: string,
): Promise<void> {
  await selfhostRequest(
    teamPath(teamId) +
      "/apps/" +
      encodeURIComponent(instanceId) +
      "/accounts/" +
      encodeURIComponent(userId),
    { method: "PUT", body: { account } },
  );
}

export async function clearTeamAppAccount(
  teamId: string,
  instanceId: string,
  userId: string,
): Promise<void> {
  await selfhostRequest(
    teamPath(teamId) +
      "/apps/" +
      encodeURIComponent(instanceId) +
      "/accounts/" +
      encodeURIComponent(userId),
    { method: "DELETE" },
  );
}
