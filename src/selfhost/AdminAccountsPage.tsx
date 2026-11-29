/**
 * Settings -> Accounts: the host administrator's people screen.
 *
 * Only an active administrator reaches it (the Settings index hides the
 * section, and the API refuses every route regardless). It lists every
 * account with what the administrator needs to decide about it — name, title,
 * standing, suspension, teams — and offers the changes they can make: create,
 * rename, write instructions, hand over by e-mail, suspend, make or remove an
 * administrator, delete.
 *
 * When the host can send e-mail, creating an account defaults to one
 * invitation the person uses to ask for a sign-in code; the address keeps
 * reading its own mail. The one-time setup code stays for the addresses that
 * cannot receive mail yet, and for an administrator who prefers it: it is
 * shown once, in this page's memory only, never written to storage and never
 * logged; closing the panel loses it, and issuing another invalidates the
 * previous one.
 *
 * A team's members, roles and shared apps are not set here: Settings -> Teams
 * is the one place a team is managed. An account's teams and an app's team are
 * shown as facts, each opening that team in Settings -> Teams.
 */
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { t, useLocale } from "@/i18n/locale";
import type { AccountSession } from "@/auth/accountTypes";
import { SettingsSection as SettingsGroup } from "@/components/settings/SettingsUI";
import {
  handleDetailTabKeys,
} from "@/components/personal-apps/appDetail/tabs";
import { SelfhostApiError, selfhostFailure } from "./selfhostApi";
import { teamSettingsPath } from "./teamClient";
import AdminActivityPanel from "./AdminActivityPanel";
import AdminAppsPanel from "./AdminAppsPanel";
import {
  createAccount,
  deleteAccount,
  grantAdmin,
  inviteAccount,
  issueSetupCode,
  listAccountsOverview,
  listApps,
  listOrganizations,
  resumeAccount,
  revokeAdmin,
  setAccountInstructions,
  suspendAccount,
  updateAccountProfile,
  type AdminAccount,
  type AdminApp,
  type AdminOrganization,
  type AdminRole,
  type CreateAccountInput,
  type IssuedSetupCode,
} from "./adminClient";

const MAX_INSTRUCTIONS_BYTES = 32 * 1024;

const ADMIN_TABS = ["accounts", "apps", "activity"] as const;
type AdminTab = (typeof ADMIN_TABS)[number];

const ADMIN_TAB_LABELS: Record<AdminTab, string> = {
  accounts: "Accounts",
  apps: "Apps",
  activity: "Activity",
};

type Load =
  | { status: "loading" }
  | { status: "error" }
  | {
      status: "ready";
      accounts: AdminAccount[];
      organizations: AdminOrganization[];
      apps: AdminApp[];
      /** Whether an invitation can reach an account's address. */
      invitations: boolean;
    };

function roleLabel(role: AdminRole): string {
  return role === "owner" ? "Owner" : role === "admin" ? "Admin" : "Member";
}

function formatDateTime(value: string, locale: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString(locale);
}

/** The domain part of an address (after its single final "@"), lowercased. */
function addressDomain(address: string): string | null {
  const at = address.lastIndexOf("@");
  return at === -1 ? null : address.slice(at + 1).toLowerCase();
}

/**
 * What choosing this App does with the typed address, in one line, or null
 * when there is nothing to say: the App links nobody automatically, or the
 * address has no domain yet.
 */
function accountRuleLine(app: AdminApp, address: string): string | null {
  const rule = app.account_rule;
  if (!rule) return null;
  const domain = addressDomain(address);
  if (domain === null) return null;
  if (rule.domain !== null && domain !== rule.domain.toLowerCase())
    return t(
      "{{value0}} gets no automatic account (only {{value1}} addresses). An administrator assigns one.",
      { value0: app.name, value1: rule.domain },
    );
  if (rule.policy === "email")
    return t("{{value0}} gets an account for {{value1}} (created if missing)", {
      value0: app.name,
      value1: address,
    });
  return t(
    "{{value0}} gets an account with the username {{value1}} (created if missing)",
    {
      value0: app.name,
      value1: address.slice(0, address.lastIndexOf("@")),
    },
  );
}

/**
 * Whether the typed address is a mailbox that does not exist yet: a chosen
 * App derives the person's account from the address itself (policy "email")
 * on a domain it accepts. Mail sent there before the first sign-in cannot be
 * read, so that person starts with the link and code shown after creation.
 */
function createsNewMailbox(
  apps: AdminApp[],
  chosen: string[],
  address: string,
): boolean {
  const domain = addressDomain(address);
  if (domain === null) return false;
  return chosen.some((instanceId) => {
    const rule = apps.find((app) => app.instance_id === instanceId)?.account_rule;
    return (
      rule?.policy === "email" &&
      (rule.domain === null || rule.domain.toLowerCase() === domain)
    );
  });
}

/**
 * What an invitation refusal means to the administrator. Any other failure
 * keeps the shared meaning, so a newer API's new code is never invented here.
 */
const INVITATION_REFUSALS: Record<string, string> = {
  invite_unavailable:
    "This installation cannot send e-mail. Hand over a link and code instead.",
  invite_rate_limited:
    "An invitation went to this account recently. Try again in a few minutes.",
  invite_delivery_failed:
    "The invitation could not be delivered. Hand over a link and code instead.",
};

function invitationFailure(cause: unknown): string {
  const code = cause instanceof SelfhostApiError ? cause.code : "";
  const message = code ? INVITATION_REFUSALS[code] : undefined;
  return message ? t(message) : selfhostFailure(cause);
}

/** The one-time hand-over panel. Never stored: its state dies with the page. */
function SetupCodePanel({
  email,
  issued,
  onDone,
  onFailure,
}: {
  email: string;
  issued: IssuedSetupCode;
  onDone: () => void;
  onFailure: (message: string) => void;
}) {
  const locale = useLocale();
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(issued.url);
      setCopied(true);
    } catch {
      onFailure("Couldn’t copy the link. Select it and copy it yourself.");
    }
  }

  return (
    <section className="settings-section settings-setup-code" aria-label={t("Setup code")}>
      <header>
        <h2>{t("Setup code")}</h2>
      </header>
      <p className="settings-description">
        {t(
          "Give this link and code to the person ({{value0}}). It is shown once and is not stored on this device.",
          { value0: email },
        )}
      </p>
      <p className="settings-code" data-setup-url>{issued.url}</p>
      <p className="settings-code" data-setup-code>{issued.code}</p>
      <p className="settings-hint">
        {t("Expires")}: {formatDateTime(issued.expires_at, locale)}
      </p>
      <div className="settings-inline-actions">
        <button type="button" className="settings-button" onClick={() => void copy()}>
          {copied ? t("Copied") : t("Copy")}
        </button>
        <button type="button" className="settings-button settings-button--primary" onClick={onDone}>
          {t("Done")}
        </button>
      </div>
    </section>
  );
}

/**
 * The create form: one person, and the apps they may use now. Teams are not
 * chosen here: a team and its members are managed in Settings -> Teams, the one
 * place a team is managed, and an account's team facts are shown read-only.
 */
function CreateAccountForm({
  apps,
  invitations,
  onCreated,
  onCancel,
  onFailure,
}: {
  apps: AdminApp[];
  /** Whether this host can deliver an invitation e-mail. */
  invitations: boolean;
  /** `invite` is whether the message is the way in for this person. */
  onCreated: (account: AdminAccount, invite: boolean) => void;
  onCancel: () => void;
  onFailure: (message: string) => void;
}) {
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [title, setTitle] = useState("");
  const [chosenApps, setChosenApps] = useState<string[]>([]);
  // The administrator's default: the person signs in with a code mailed to
  // the address they already read, not with a link this administrator hands
  // over. Unticking it keeps the setup code flow.
  const [sendInvite, setSendInvite] = useState(true);
  const [busy, setBusy] = useState(false);

  function toggleApp(instanceId: string) {
    setChosenApps((current) =>
      current.includes(instanceId)
        ? current.filter((item) => item !== instanceId)
        : [...current, instanceId],
    );
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !email.trim()) return;
    setBusy(true);
    try {
      const input: CreateAccountInput = { email: email.trim() };
      if (name.trim()) input.name = name.trim();
      if (title.trim()) input.title = title.trim();
      if (chosenApps.length) input.apps = chosenApps;
      const address = email.trim();
      onCreated(
        await createAccount(input),
        // A mailbox that does not exist yet cannot receive the message;
        // everything else is invited unless the administrator unticked it.
        invitations &&
          sendInvite &&
          !createsNewMailbox(apps, chosenApps, address),
      );
    } catch (cause) {
      onFailure(selfhostFailure(cause));
    } finally {
      setBusy(false);
    }
  }

  const address = email.trim();
  // A mailbox that does not exist yet receives nothing until the first
  // sign-in, so this address always starts with a link and code.
  const newMailbox = createsNewMailbox(apps, chosenApps, address);
  const inviteOffered = invitations && !newMailbox;

  return (
    <form className="settings-create-account" onSubmit={(event) => void submit(event)}>
      <div className="settings-create-account-fields">
        <label className="settings-create-account-field">
          <span>{t("Sign-in email address")}</span>
          <input
            className="settings-input"
            type="email"
            aria-label={t("Sign-in email address")}
            value={email}
            disabled={busy}
            required
            onChange={(event) => setEmail(event.target.value)}
          />
          <span className="settings-hint settings-create-account-hint">
            {t(
              "Sign-in codes are sent to this address. The first sign-in uses the link and code shown after the account is created.",
            )}
          </span>
        </label>
        <label className="settings-create-account-field">
          <span>{t("Display name")}</span>
          <input
            className="settings-input"
            aria-label={t("Display name")}
            value={name}
            disabled={busy}
            onChange={(event) => setName(event.target.value)}
          />
        </label>
        <label className="settings-create-account-field">
          <span>{t("Title")}</span>
          <input
            className="settings-input"
            aria-label={t("Title")}
            value={title}
            disabled={busy}
            onChange={(event) => setTitle(event.target.value)}
          />
        </label>
      </div>
      {apps.length ? (
        <div className="settings-create-account-apps">
          <span>{t("Apps")}</span>
          {apps.map((app) => {
            const checked = chosenApps.includes(app.instance_id);
            const rule = checked ? accountRuleLine(app, address) : null;
            return (
              <div key={app.instance_id} className="settings-create-account-app">
                <label className="settings-create-account-app-choice">
                  <input
                    type="checkbox"
                    aria-label={app.name}
                    checked={checked}
                    disabled={busy}
                    onChange={() => toggleApp(app.instance_id)}
                  />
                  {app.name}
                </label>
                {rule === null ? null : (
                  <span className="settings-hint settings-create-account-app-rule">
                    {rule}
                  </span>
                )}
              </div>
            );
          })}
        </div>
      ) : null}
      {invitations ? (
        <div className="settings-create-account-invite">
          <label className="settings-create-account-app-choice">
            <input
              type="checkbox"
              aria-label={t("Send an invitation e-mail")}
              checked={inviteOffered && sendInvite}
              disabled={busy || !inviteOffered}
              onChange={(event) => setSendInvite(event.target.checked)}
            />
            {t("Send an invitation e-mail")}
          </label>
          {newMailbox ? (
            <span className="settings-hint settings-create-account-app-rule">
              {t(
                "This address can't receive mail yet, so the first sign-in uses the link and code shown after creation.",
              )}
            </span>
          ) : null}
        </div>
      ) : null}
      <div className="settings-inline-actions">
        <button type="submit" className="settings-button settings-button--primary" disabled={busy || !email.trim()}>
          {busy ? t("Adding…") : t("Create account")}
        </button>
        <button type="button" className="settings-button" disabled={busy} onClick={onCancel}>
          {t("Cancel")}
        </button>
      </div>
    </form>
  );
}

/**
 * One account, with the changes an administrator can make to it.
 *
 * The account's teams are facts, not controls: a team's roster and roles are
 * managed in Settings -> Teams, so each team name opens that team there.
 */
function AccountRow({
  account,
  invitations,
  onUpdated,
  onDeleted,
  onFailure,
  onSetupCode,
  onInvited,
  onOpenTeam,
}: {
  account: AdminAccount;
  /** Whether this host can deliver an invitation e-mail. */
  invitations: boolean;
  onUpdated: (account: AdminAccount) => void;
  onDeleted: (userId: string) => void;
  onFailure: (message: string) => void;
  onSetupCode: (account: AdminAccount) => void;
  /** Called after one invitation was accepted for delivery. */
  onInvited: (account: AdminAccount) => void;
  onOpenTeam: (teamId: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [instructionsOpen, setInstructionsOpen] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [confirmingSuspend, setConfirmingSuspend] = useState(false);
  const [name, setName] = useState(account.name ?? "");
  const [title, setTitle] = useState(account.title ?? "");
  const [instructions, setInstructions] = useState("");
  const [saveState, setSaveState] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [inviting, setInviting] = useState(false);

  async function resendInvitation() {
    if (inviting) return;
    setInviting(true);
    setSaveState("");
    try {
      await inviteAccount(account.id);
      onInvited(account);
    } catch (cause) {
      // A 429 says when it can be sent again; the shared refusals do not
      // know this route, so its meaning is read here.
      onFailure(invitationFailure(cause));
    } finally {
      setInviting(false);
    }
  }

  async function run(key: string, work: () => Promise<void>) {
    if (busy) return;
    setBusy(key);
    setSaveState("");
    try {
      await work();
    } catch (cause) {
      onFailure(selfhostFailure(cause));
    } finally {
      setBusy(null);
    }
  }

  const instructionsBytes = new TextEncoder().encode(instructions).length;

  return (
    <div className="settings-action-row" data-account={account.id}>
      <div>
        <div className="settings-action-title">{account.email}</div>
        <div className="settings-action-desc">
          {[account.name, account.title].filter(Boolean).join(" · ")}
        </div>
        <div className="settings-action-desc">
          {[
            account.is_owner ? t("Host owner") : "",
            account.is_admin ? t("Administrator") : "",
            account.suspended_at ? t("Suspended") : "",
          ]
            .filter(Boolean)
            .join(" · ")}
        </div>
        {account.organizations.length ? (
          <div className="settings-action-desc">
            {account.organizations.map((organization, index) => (
              <span key={organization.id}>
                {index > 0 ? " · " : null}
                <button
                  type="button"
                  className="settings-link"
                  onClick={() => onOpenTeam(organization.id)}
                >{organization.name}</button>
                {" (" + t(roleLabel(organization.role)) + ")"}
              </span>
            ))}
          </div>
        ) : null}
      </div>
      <div className="section-actions">
        <button
          type="button"
          className="settings-link"
          disabled={busy !== null}
          onClick={() => {
            setName(account.name ?? "");
            setTitle(account.title ?? "");
            setEditing((current) => !current);
          }}
        >{t("Edit")}</button>
        <button
          type="button"
          className="settings-link"
          disabled={busy !== null}
          onClick={() => setInstructionsOpen((current) => !current)}
        >{t("Instructions")}</button>
        {/* A suspended account cannot be signed in, so a setup code for it
            would be a dead end; the API refuses one. */}
        {account.suspended_at ? null : (
          <button
            type="button"
            className="settings-link"
            disabled={busy !== null}
            onClick={() => onSetupCode(account)}
          >{t("Issue setup code")}</button>
        )}
        {/* The other hand-over: mail, when this host can send it and the
            account can be signed in. */}
        {invitations && !account.suspended_at ? (
          <button
            type="button"
            className="settings-link"
            disabled={busy !== null || inviting}
            onClick={() => void resendInvitation()}
          >{t("Resend invitation")}</button>
        ) : null}
        {account.is_owner ? null : account.suspended_at ? (
          <button
            type="button"
            className="settings-link"
            disabled={busy !== null}
            onClick={() =>
              void run("resume", async () => {
                onUpdated(await resumeAccount(account.id));
              })
            }
          >{t("Resume")}</button>
        ) : (
          <button
            type="button"
            className="settings-link"
            disabled={busy !== null}
            onClick={() => setConfirmingSuspend(true)}
          >{t("Suspend")}</button>
        )}
        {account.is_owner ? null : account.is_admin ? (
          <button
            type="button"
            className="settings-link"
            disabled={busy !== null}
            onClick={() =>
              void run("revoke-admin", async () => {
                onUpdated(await revokeAdmin(account.id));
              })
            }
          >{t("Remove admin")}</button>
        ) : (
          <button
            type="button"
            className="settings-link"
            disabled={busy !== null}
            onClick={() =>
              void run("grant-admin", async () => {
                onUpdated(await grantAdmin(account.id));
              })
            }
          >{t("Make admin")}</button>
        )}
        {/* An account that is (or was) an administrator cannot be deleted:
            the host refuses it, and offering the button would only teach the
            administrator that the control does nothing. */}
        {account.is_admin ? null : (
          <button
            type="button"
            className="settings-link settings-delete-link"
            disabled={busy !== null}
            onClick={() => setConfirmingDelete(true)}
          >{t("Delete")}</button>
        )}
      </div>

      {editing ? (
        <form
          className="settings-action-row settings-subpanel"
          onSubmit={(event) => {
            event.preventDefault();
            if (!name.trim()) return;
            const change: { name?: string; title?: string | null } = {
              title: title.trim() ? title.trim() : null,
            };
            if (name.trim()) change.name = name.trim();
            void run("profile", async () => {
              const updated = await updateAccountProfile(account.id, change);
              onUpdated(updated);
              setEditing(false);
              setSaveState("Saved.");
            });
          }}
        >
          <div className="settings-inline-actions">
            <label className="settings-field">
              <span>{t("Display name")}</span>
              <input
                className="settings-input"
                aria-label={t("Display name")}
                value={name}
                disabled={busy !== null}
                onChange={(event) => setName(event.target.value)}
              />
            </label>
            <label className="settings-field">
              <span>{t("Title")}</span>
              <input
                className="settings-input"
                aria-label={t("Title")}
                value={title}
                disabled={busy !== null}
                onChange={(event) => setTitle(event.target.value)}
              />
            </label>
            <button
              type="submit"
              className="settings-button settings-button--primary"
              disabled={busy !== null || !name.trim()}
            >{busy === "profile" ? t("Saving…") : t("Save")}</button>
            <button
              type="button"
              className="settings-button"
              disabled={busy !== null}
              onClick={() => setEditing(false)}
            >{t("Cancel")}</button>
          </div>
        </form>
      ) : null}

      {instructionsOpen ? (
        <form
          className="settings-action-row settings-subpanel"
          onSubmit={(event) => {
            event.preventDefault();
            void run("instructions", async () => {
              await setAccountInstructions(account.id, instructions.trim() ? instructions : null);
              setSaveState("Saved.");
            });
          }}
        >
          <label className="settings-field">
            <span>{t("Instructions")}</span>
            <textarea
              className="settings-input settings-code"
              aria-label={t("Instructions")}
              rows={8}
              value={instructions}
              disabled={busy !== null}
              onChange={(event) => setInstructions(event.target.value)}
            />
          </label>
          <p className="settings-hint">
            {t("{{value0}} of {{value1}} bytes", {
              value0: instructionsBytes,
              value1: MAX_INSTRUCTIONS_BYTES,
            })}
            {account.has_instructions ? " · " + t("This account has instructions.") : ""}
          </p>
          <p className="settings-hint">
            {t("The current text is not shown. Saving replaces it.")}
          </p>
          <div className="settings-inline-actions">
            <button
              type="submit"
              className="settings-button settings-button--primary"
              disabled={busy !== null || instructionsBytes > MAX_INSTRUCTIONS_BYTES}
            >{busy === "instructions" ? t("Saving…") : t("Save")}</button>
            <button
              type="button"
              className="settings-button settings-button--danger"
              disabled={busy !== null}
              onClick={() =>
                void run("clear-instructions", async () => {
                  await setAccountInstructions(account.id, null);
                  setInstructions("");
                  setSaveState("Saved.");
                })
              }
            >{t("Clear instructions")}</button>
          </div>
        </form>
      ) : null}

      {confirmingSuspend ? (
        <div className="settings-action-row settings-subpanel" role="alert">
          <div>
            <div className="settings-action-title">{t("Suspend this account?")}</div>
            <div className="settings-action-desc">
              {t("They are signed out everywhere and cannot sign in until resumed.")}
            </div>
          </div>
          <div className="section-actions">
            <button
              type="button"
              className="settings-button settings-button--danger"
              disabled={busy !== null}
              onClick={() =>
                void run("suspend", async () => {
                  onUpdated(await suspendAccount(account.id));
                  setConfirmingSuspend(false);
                })
              }
            >{t("Suspend account")}</button>
            <button
              type="button"
              className="settings-button"
              disabled={busy !== null}
              onClick={() => setConfirmingSuspend(false)}
            >{t("Cancel")}</button>
          </div>
        </div>
      ) : null}

      {confirmingDelete ? (
        <div className="settings-action-row settings-subpanel" role="alert">
          <div>
            <div className="settings-action-title">{t("Delete this account?")}</div>
            <div className="settings-action-desc">
              {t("This permanently removes the account. Apps, teams and data it still owns must be settled first.")}
            </div>
          </div>
          <div className="section-actions">
            <button
              type="button"
              className="settings-button settings-button--danger"
              disabled={busy !== null}
              onClick={() =>
                void run("delete", async () => {
                  await deleteAccount(account.id);
                  onDeleted(account.id);
                  setConfirmingDelete(false);
                })
              }
            >{t("Delete account")}</button>
            <button
              type="button"
              className="settings-button"
              disabled={busy !== null}
              onClick={() => setConfirmingDelete(false)}
            >{t("Cancel")}</button>
          </div>
        </div>
      ) : null}

      {saveState ? <p className="settings-success" role="status">{t(saveState)}</p> : null}
    </div>
  );
}

export default function AdminAccountsPage({
  session,
  navigate,
}: {
  session: AccountSession;
  /**
   * Routes to a team inside Settings -> Teams. The section is reachable from
   * here even when this administrator is not a team member: it opens read-only.
   */
  navigate?: (path: string) => void;
}) {
  useLocale();
  const isAdmin = session.user.is_admin === true;
  const [load, setLoad] = useState<Load>({ status: "loading" });
  const [failure, setFailure] = useState("");
  const [creating, setCreating] = useState(false);
  const [issued, setIssued] = useState<{ email: string; code: IssuedSetupCode } | null>(null);
  // The invitation result: a message went out, or it did not and the setup
  // code is the way in. The account is kept so the alternative can be issued.
  const [invitation, setInvitation] = useState<{
    account: AdminAccount;
    status: "sent" | "failed";
  } | null>(null);
  const [tab, setTab] = useState<AdminTab>("accounts");

  const refresh = useCallback(async () => {
    setLoad({ status: "loading" });
    try {
      const [overview, organizations, apps] = await Promise.all([
        listAccountsOverview(),
        listOrganizations(),
        listApps(),
      ]);
      setLoad({
        status: "ready",
        accounts: overview.accounts,
        organizations,
        apps,
        invitations: overview.invitations.available,
      });
    } catch {
      setLoad({ status: "error" });
    }
  }, []);

  useEffect(() => {
    if (isAdmin) void refresh();
  }, [isAdmin, refresh]);

  if (!isAdmin) return null;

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
        <span>{t("Couldn’t load accounts.")}</span>
        <button type="button" className="settings-link" onClick={() => void refresh()}>
          {t("Try again")}
        </button>
      </div>
    );
  }

  const applyUpdated = (updated: AdminAccount) => {
    setLoad((current) =>
      current.status === "ready"
        ? {
            ...current,
            accounts: current.accounts.map((account) =>
              account.id === updated.id ? updated : account,
            ),
          }
        : current,
    );
  };

  const applyCreated = (account: AdminAccount) => {
    setLoad((current) =>
      current.status === "ready"
        ? { ...current, accounts: [...current.accounts, account] }
        : current,
    );
    setCreating(false);
  };

  const issue = async (account: AdminAccount) => {
    setFailure("");
    // The setup code replaces an invitation notice: one hand-over at a time.
    setInvitation(null);
    try {
      setIssued({ email: account.email, code: await issueSetupCode(account.id) });
    } catch (cause) {
      setFailure(selfhostFailure(cause));
    }
  };

  /** After the account exists: mail the invitation, or hand over a code. */
  const created = async (account: AdminAccount, invite: boolean) => {
    if (!invite) {
      void issue(account);
      return;
    }
    try {
      await inviteAccount(account.id);
      setInvitation({ account, status: "sent" });
    } catch (cause) {
      setFailure(invitationFailure(cause));
      setInvitation({ account, status: "failed" });
    }
  };

  const resent = (account: AdminAccount) => {
    setFailure("");
    setIssued(null);
    setInvitation({ account, status: "sent" });
  };

  const { accounts, organizations, apps, invitations } = load;
  const ownerCount = accounts.filter((account) => account.is_owner).length;

  // A team's one place is Settings -> Teams, whether or not this administrator
  // is a member of it; the team screen itself refuses changes to a non-member.
  const openTeam = (teamId: string) => {
    const path = teamSettingsPath(teamId);
    if (navigate) navigate(path);
    else window.location.assign(path);
  };

  return (
    <>
      {failure ? <p className="settings-error" role="alert">{t(failure)}</p> : null}
      {issued ? (
        <SetupCodePanel
          email={issued.email}
          issued={issued.code}
          onDone={() => setIssued(null)}
          onFailure={setFailure}
        />
      ) : null}
      {invitation ? (
        <div className="settings-action-row settings-invitation">
          {invitation.status === "sent" ? (
            <p className="settings-description" role="status">
              {t(
                "Invitation sent to {{value0}}. They sign in by entering this address on the sign-in page and using the code they receive.",
                { value0: invitation.account.email },
              )}
            </p>
          ) : null}
          <div className="settings-inline-actions">
            <button
              type="button"
              className="settings-button"
              onClick={() => void issue(invitation.account)}
            >{t("Issue a link and code instead")}</button>
            <button
              type="button"
              className="settings-button"
              onClick={() => setInvitation(null)}
            >{t("Done")}</button>
          </div>
        </div>
      ) : null}
      {/* One area, three reaches: the people, the apps they use, and what the
          installation recorded. Rendered only for an administrator. */}
      <nav
        className="detail-tabs"
        role="tablist"
        aria-label={t("Administration sections")}
        onKeyDown={handleDetailTabKeys}
      >
        {ADMIN_TABS.map((item) => (
          <button
            key={item}
            type="button"
            role="tab"
            aria-selected={tab === item}
            tabIndex={tab === item ? 0 : -1}
            className={tab === item ? "detail-tab detail-tab--active" : "detail-tab"}
            onClick={() => setTab(item)}
          >{t(ADMIN_TAB_LABELS[item])}</button>
        ))}
      </nav>
      {tab === "apps" ? <AdminAppsPanel onOpenTeam={openTeam} /> : null}
      {tab === "activity" ? (
        <AdminActivityPanel
          accounts={accounts}
          apps={apps}
          organizations={organizations}
        />
      ) : null}
      {tab !== "accounts" ? null : (
      <SettingsGroup title={t("Accounts")}>
        {creating ? null : (
          <div className="settings-inline-actions">
            <button
              type="button"
              className="settings-button settings-button--primary"
              onClick={() => {
                setFailure("");
                setCreating(true);
              }}
            >{t("Create account")}</button>
            <span className="settings-hint">
              {t("{{value0}} accounts · {{value1}} {{value2}}", {
                value0: accounts.length,
                value1: ownerCount,
                value2: ownerCount === 1 ? t("Host owner") : t("Host owners"),
              })}
            </span>
          </div>
        )}
        {creating ? (
          <CreateAccountForm
            apps={apps}
            invitations={invitations}
            onCreated={(account, invite) => {
              applyCreated(account);
              void created(account, invite);
            }}
            onCancel={() => setCreating(false)}
            onFailure={setFailure}
          />
        ) : null}
        {accounts.length === 0 ? (
          <p className="settings-action-row settings-action-desc">{t("No accounts yet.")}</p>
        ) : null}
        {accounts.map((account) => (
          <AccountRow
            key={account.id}
            account={account}
            invitations={invitations}
            onUpdated={applyUpdated}
            onDeleted={(userId) =>
              setLoad((current) =>
                current.status === "ready"
                  ? {
                      ...current,
                      accounts: current.accounts.filter((item) => item.id !== userId),
                    }
                  : current,
              )
            }
            onFailure={setFailure}
            onSetupCode={(target) => void issue(target)}
            onInvited={resent}
            onOpenTeam={openTeam}
          />
        ))}
      </SettingsGroup>
      )}
    </>
  );
}
