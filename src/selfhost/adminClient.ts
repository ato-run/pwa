/**
 * The host administrator's API, rooted at /v1/selfhost/admin.
 *
 * Every route requires an active administrator; the server refuses the rest,
 * so this client is only ever called from the administrator's screen. The
 * shapes below are read defensively: a host from an older build answers 404,
 * and a screen reports "couldn't load" instead of crashing on a field it does
 * not send.
 */
import {
  arrayOf,
  recordOf,
  selfhostRequest,
  textOf,
  type RequestOptions,
} from "./selfhostApi";

export const ADMIN_ROLES = ["owner", "admin", "member"] as const;
export type AdminRole = (typeof ADMIN_ROLES)[number];

export function isAdminRole(value: unknown): value is AdminRole {
  return (
    typeof value === "string" &&
    (ADMIN_ROLES as readonly string[]).includes(value)
  );
}

export interface AccountTeam {
  id: string;
  name: string;
  role: AdminRole;
}

export interface AdminAccount {
  id: string;
  email: string;
  name: string | null;
  title: string | null;
  is_admin: boolean;
  is_owner: boolean;
  suspended_at: string | null;
  created_at: string | null;
  /** Whether an administrator wrote instructions for this account. */
  has_instructions: boolean;
  organizations: AccountTeam[];
}

export interface OrganizationMember {
  user_id: string;
  email: string | null;
  name: string | null;
  role: AdminRole;
}

export interface AdminOrganization {
  id: string;
  name: string;
  members: OrganizationMember[];
  apps: { instance_id: string; name: string }[];
}

/** How an App derives a person's account from the address on its own. */
export interface AdminAccountRule {
  policy: "email" | "email_local";
  domain: string | null;
}

export interface AdminApp {
  instance_id: string;
  name: string;
  owner: { id: string; email: string | null };
  members: { user_id: string; email: string | null; role: string }[];
  organization: { id: string; name: string } | null;
  /** Null when the App links nobody automatically. */
  account_rule: AdminAccountRule | null;
}

export interface AdminEvent {
  id: string;
  actor: { id: string; email: string | null } | null;
  action: string;
  target_kind: string;
  target_id: string;
  created_at: string | null;
}

/** The one-time hand-over: shown once and never stored by the page. */
export interface IssuedSetupCode {
  code: string;
  url: string;
  expires_at: string;
}

/** What the create form sends: one person with their places chosen now. */
export interface CreateAccountInput {
  email: string;
  name?: string;
  title?: string;
  organizations?: { id: string; role: AdminRole }[];
  apps?: string[];
}

function normalizeRole(value: unknown): AdminRole {
  return isAdminRole(value) ? value : "member";
}

function normalizeAccount(value: unknown): AdminAccount | null {
  const account = recordOf(value);
  const id = textOf(account.id);
  const email = textOf(account.email);
  if (!id || !email) return null;
  return {
    id,
    email,
    name: textOf(account.name),
    title: textOf(account.title),
    is_admin: account.is_admin === true,
    is_owner: account.is_owner === true,
    suspended_at: textOf(account.suspended_at),
    created_at: textOf(account.created_at),
    has_instructions: account.has_instructions === true,
    organizations: arrayOf(account.organizations)
      .map(recordOf)
      .filter((row) => textOf(row.id) !== null && textOf(row.name) !== null)
      .map((row) => ({
        id: textOf(row.id) ?? "",
        name: textOf(row.name) ?? "",
        role: normalizeRole(row.role),
      })),
  };
}

function normalizeMember(row: unknown): OrganizationMember | null {
  const member = recordOf(row);
  const userId = textOf(member.user_id);
  if (!userId) return null;
  return {
    user_id: userId,
    email: textOf(member.email),
    name: textOf(member.name),
    role: normalizeRole(member.role),
  };
}

function normalizeOrganization(value: unknown): AdminOrganization | null {
  const organization = recordOf(value);
  const id = textOf(organization.id);
  const name = textOf(organization.name);
  if (!id || !name) return null;
  return {
    id,
    name,
    members: arrayOf(organization.members)
      .map(normalizeMember)
      .filter((member): member is OrganizationMember => member !== null),
    apps: arrayOf(organization.apps)
      .map(recordOf)
      .filter((app) => textOf(app.instance_id) !== null)
      .map((app) => ({
        instance_id: textOf(app.instance_id) ?? "",
        name: textOf(app.name) ?? "",
      })),
  };
}

/** The rule as the API states it; an older API's absence is "no rule". */
function normalizeAccountRule(value: unknown): AdminAccountRule | null {
  const rule = recordOf(value);
  const policy =
    rule.policy === "email"
      ? "email"
      : rule.policy === "email_local"
        ? "email_local"
        : null;
  if (!policy) return null;
  if (rule.domain === null) return { policy, domain: null };
  if (typeof rule.domain !== "string" || !rule.domain.trim()) return null;
  return { policy, domain: rule.domain.trim() };
}

function normalizeApp(value: unknown): AdminApp | null {
  const app = recordOf(value);
  const instanceId = textOf(app.instance_id);
  if (!instanceId) return null;
  const owner = recordOf(app.owner);
  const shared = recordOf(app.organization);
  return {
    instance_id: instanceId,
    name: textOf(app.name) ?? "",
    owner: {
      id: textOf(owner.id) ?? "",
      email: textOf(owner.email),
    },
    members: arrayOf(app.members)
      .map(recordOf)
      .filter((member) => textOf(member.user_id) !== null)
      .map((member) => ({
        user_id: textOf(member.user_id) ?? "",
        email: textOf(member.email),
        role: textOf(member.role) ?? "editor",
      })),
    organization:
      textOf(shared.id) !== null && textOf(shared.name) !== null
        ? { id: textOf(shared.id) ?? "", name: textOf(shared.name) ?? "" }
        : null,
    account_rule: normalizeAccountRule(app.account_rule),
  };
}

function normalizeEvent(value: unknown): AdminEvent | null {
  const event = recordOf(value);
  const id = textOf(event.id);
  if (!id) return null;
  const actor = recordOf(event.actor);
  const actorId = textOf(actor.id);
  return {
    id,
    actor: actorId ? { id: actorId, email: textOf(actor.email) } : null,
    action: textOf(event.action) ?? "",
    target_kind: textOf(event.target_kind) ?? "",
    target_id: textOf(event.target_id) ?? "",
    created_at: textOf(event.created_at),
  };
}

/** Whether this installation can deliver an invitation to an address. */
export interface AdminInvitations {
  available: boolean;
}

/** The account list, with whether an invitation is an option on this host. */
export interface AdminAccountsOverview {
  accounts: AdminAccount[];
  invitations: AdminInvitations;
}

export async function listAccountsOverview(
  options: RequestOptions = {},
): Promise<AdminAccountsOverview> {
  const body = recordOf(await selfhostRequest("/v1/selfhost/admin/users", options));
  return {
    accounts: arrayOf(body.users)
      .map(normalizeAccount)
      .filter((account): account is AdminAccount => account !== null),
    // A host from an older build does not state this: then the setup code
    // stays the hand-over, exactly as before.
    invitations: { available: recordOf(body.invitations).available === true },
  };
}

/** The accounts alone, for the screens that do not hand one over. */
export async function listAccounts(
  options: RequestOptions = {},
): Promise<AdminAccount[]> {
  return (await listAccountsOverview(options)).accounts;
}

/**
 * Send one invitation to the account's address. The message carries no code:
 * the person asks for a sign-in code at the sign-in screen it names.
 */
export async function inviteAccount(userId: string): Promise<void> {
  await selfhostRequest(
    "/v1/selfhost/admin/users/" + encodeURIComponent(userId) + "/invite",
    { method: "POST", body: {} },
  );
}

export async function createAccount(
  input: CreateAccountInput,
): Promise<AdminAccount> {
  const body = recordOf(
    await selfhostRequest("/v1/selfhost/admin/users", {
      method: "POST",
      body: input,
    }),
  );
  const account = normalizeAccount(body.user);
  if (!account) throw new Error("invalid_account");
  return account;
}

export async function updateAccountProfile(
  userId: string,
  change: { name?: string; title?: string | null },
): Promise<AdminAccount> {
  const body = recordOf(
    await selfhostRequest(
      "/v1/selfhost/admin/users/" + encodeURIComponent(userId),
      { method: "PATCH", body: change },
    ),
  );
  const account = normalizeAccount(body.user);
  if (!account) throw new Error("invalid_account");
  return account;
}


export async function setAccountInstructions(
  userId: string,
  instructions: string | null,
): Promise<AdminAccount> {
  const body = recordOf(
    await selfhostRequest(
      "/v1/selfhost/admin/users/" + encodeURIComponent(userId) + "/instructions",
      { method: "PUT", body: { instructions } },
    ),
  );
  const account = normalizeAccount(body.user);
  if (!account) throw new Error("invalid_account");
  return account;
}

export async function issueSetupCode(
  userId: string,
): Promise<IssuedSetupCode> {
  const body = recordOf(
    await selfhostRequest(
      "/v1/selfhost/admin/users/" + encodeURIComponent(userId) + "/setup-code",
      { method: "POST", body: {} },
    ),
  );
  return {
    code: textOf(body.code) ?? "",
    url: textOf(body.url) ?? "",
    expires_at: textOf(body.expires_at) ?? "",
  };
}

export async function suspendAccount(userId: string): Promise<AdminAccount> {
  const body = recordOf(
    await selfhostRequest(
      "/v1/selfhost/admin/users/" + encodeURIComponent(userId) + "/suspend",
      { method: "POST", body: {} },
    ),
  );
  const account = normalizeAccount(body.user);
  if (!account) throw new Error("invalid_account");
  return account;
}

export async function resumeAccount(userId: string): Promise<AdminAccount> {
  const body = recordOf(
    await selfhostRequest(
      "/v1/selfhost/admin/users/" + encodeURIComponent(userId) + "/resume",
      { method: "POST", body: {} },
    ),
  );
  const account = normalizeAccount(body.user);
  if (!account) throw new Error("invalid_account");
  return account;
}

export async function grantAdmin(userId: string): Promise<AdminAccount> {
  const body = recordOf(
    await selfhostRequest(
      "/v1/selfhost/admin/users/" + encodeURIComponent(userId) + "/admin",
      { method: "POST", body: {} },
    ),
  );
  const account = normalizeAccount(body.user);
  if (!account) throw new Error("invalid_account");
  return account;
}

export async function revokeAdmin(userId: string): Promise<AdminAccount> {
  const body = recordOf(
    await selfhostRequest(
      "/v1/selfhost/admin/users/" + encodeURIComponent(userId) + "/admin",
      { method: "DELETE" },
    ),
  );
  const account = normalizeAccount(body.user);
  if (!account) throw new Error("invalid_account");
  return account;
}

export async function deleteAccount(userId: string): Promise<void> {
  await selfhostRequest(
    "/v1/selfhost/admin/users/" + encodeURIComponent(userId),
    { method: "DELETE" },
  );
}

export async function listOrganizations(
  options: RequestOptions = {},
): Promise<AdminOrganization[]> {
  const body = recordOf(
    await selfhostRequest("/v1/selfhost/admin/organizations", options),
  );
  return arrayOf(body.organizations)
    .map(normalizeOrganization)
    .filter((organization): organization is AdminOrganization => organization !== null);
}

export async function listApps(
  options: RequestOptions = {},
): Promise<AdminApp[]> {
  const body = recordOf(await selfhostRequest("/v1/selfhost/admin/apps", options));
  return arrayOf(body.apps)
    .map(normalizeApp)
    .filter((app): app is AdminApp => app !== null);
}

export async function addAppMember(
  instanceId: string,
  userId: string,
): Promise<void> {
  await selfhostRequest(
    "/v1/selfhost/admin/apps/" + encodeURIComponent(instanceId) + "/members",
    { method: "POST", body: { user_id: userId } },
  );
}

export async function removeAppMember(
  instanceId: string,
  userId: string,
): Promise<void> {
  await selfhostRequest(
    "/v1/selfhost/admin/apps/" +
      encodeURIComponent(instanceId) +
      "/members/" +
      encodeURIComponent(userId),
    { method: "DELETE" },
  );
}

export async function shareAppWithTeam(
  instanceId: string,
  organizationId: string,
): Promise<void> {
  await selfhostRequest(
    "/v1/selfhost/admin/apps/" + encodeURIComponent(instanceId) + "/organization",
    { method: "PUT", body: { organization_id: organizationId } },
  );
}

export async function unshareApp(instanceId: string): Promise<void> {
  await selfhostRequest(
    "/v1/selfhost/admin/apps/" + encodeURIComponent(instanceId) + "/organization",
    { method: "DELETE" },
  );
}

export async function listAdminEvents(
  limit = 50,
  options: RequestOptions = {},
): Promise<AdminEvent[]> {
  const body = recordOf(
    await selfhostRequest(
      "/v1/selfhost/admin/events?limit=" + String(limit),
      options,
    ),
  );
  return arrayOf(body.events)
    .map(normalizeEvent)
    .filter((event): event is AdminEvent => event !== null);
}
