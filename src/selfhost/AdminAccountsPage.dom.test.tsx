// @vitest-environment jsdom
//
// Settings -> Accounts for host administrators: every account with the facts
// an administrator acts on, the changes they can make, the one-time setup code
// shown once and never stored, refusals as their meaning, and the gating that
// keeps the section (and every request) away from everybody else.
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const client = vi.hoisted(() => ({
  listAccounts: vi.fn(),
  listAccountsOverview: vi.fn(),
  createAccount: vi.fn(),
  updateAccountProfile: vi.fn(),
  setAccountInstructions: vi.fn(),
  issueSetupCode: vi.fn(),
  inviteAccount: vi.fn(),
  suspendAccount: vi.fn(),
  resumeAccount: vi.fn(),
  grantAdmin: vi.fn(),
  revokeAdmin: vi.fn(),
  deleteAccount: vi.fn(),
  listOrganizations: vi.fn(),
  listApps: vi.fn(),
  addAppMember: vi.fn(),
  removeAppMember: vi.fn(),
  listAdminEvents: vi.fn(),
}));
vi.mock("./adminClient", async () => {
  const actual = await vi.importActual<typeof import("./adminClient")>("./adminClient");
  return { ...actual, ...client };
});

import { coreExtensions } from "@/app/extensions/core";
import { installExtensions } from "@/app/extensions/registry";
import SettingsIndex from "@/components/SettingsIndex";
import { SelfhostApiError } from "./selfhostApi";
import { selfhostExtensions } from "./SelfhostApp";
import AdminAccountsPage from "./AdminAccountsPage";
import type { AdminAccount, AdminApp, AdminOrganization } from "./adminClient";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const writeText = vi.fn(async () => {});

const adminSession = {
  user: { id: "u_admin", email: "admin@example.invalid", is_admin: true },
  expiresAt: null,
};

const ISSUED = {
  code: "CODE1234567890",
  url: "https://host.example/setup#code=CODE1234567890",
  expires_at: "2026-11-22T12:00:00.000Z",
};

function account(overrides: Partial<AdminAccount> = {}): AdminAccount {
  return {
    id: "u_dev",
    email: "dev@example.invalid",
    name: "Dev",
    title: "Engineer",
    is_admin: false,
    is_owner: false,
    suspended_at: null,
    created_at: "2026-11-01T00:00:00.000Z",
    has_instructions: false,
    organizations: [{ id: "org_1", name: "Acme", role: "member" }],
    ...overrides,
  };
}

const organizations: AdminOrganization[] = [
  { id: "org_1", name: "Acme", members: [], apps: [] },
  { id: "org_2", name: "Beta", members: [], apps: [] },
];
const apps: AdminApp[] = [
  {
    instance_id: "cinst_1",
    name: "Notes",
    owner: { id: "u_admin", email: "admin@example.invalid" },
    members: [],
    organization: null,
    account_rule: null,
  },
];

let container: HTMLDivElement;
let root: Root | null = null;
let navigated: string[] = [];

async function flush(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
}

async function waitFor(check: () => boolean, timeoutMs = 3000): Promise<void> {
  const started = Date.now();
  while (!check()) {
    if (Date.now() - started > timeoutMs) throw new Error("timed out waiting for the screen");
    await flush();
  }
}

async function mountPage(session = adminSession): Promise<void> {
  container = document.createElement("div");
  document.body.appendChild(container);
  await act(async () => {
    root = createRoot(container);
    root.render(
      <AdminAccountsPage
        session={session}
        navigate={(route) => navigated.push(route)}
      />,
    );
  });
  await flush();
}

async function unmount(): Promise<void> {
  await act(() => root?.unmount());
  container?.remove();
  root = null;
}

function buttonIn(scope: ParentNode, text: string): HTMLButtonElement {
  const found = Array.from(scope.querySelectorAll("button")).find(
    (element) => element.textContent?.trim() === text,
  );
  if (!found) throw new Error("no button " + text);
  return found as HTMLButtonElement;
}

function row(id: string): HTMLElement {
  const found = container.querySelector<HTMLElement>('[data-account="' + id + '"]');
  if (!found) throw new Error("no row " + id);
  return found;
}

function setInput(element: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement, value: string, event = "input") {
  const prototype =
    element instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : element instanceof HTMLSelectElement
        ? HTMLSelectElement.prototype
        : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(prototype, "value")!.set!.call(element, value);
  element.dispatchEvent(new Event(event, { bubbles: true }));
}

function field(selector: string): HTMLInputElement | HTMLTextAreaElement {
  const found = container.querySelector<HTMLInputElement | HTMLTextAreaElement>(selector);
  if (!found) throw new Error("no field " + selector);
  return found;
}

beforeEach(() => {
  vi.clearAllMocks();
  navigated = [];
  localStorage.clear();
  sessionStorage.clear();
  writeText.mockClear();
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: { writeText },
  });
  installExtensions(coreExtensions);
  const accounts = [
    account({
      id: "u_admin",
      email: "admin@example.invalid",
      name: "Ada",
      title: "Host administrator",
      is_admin: true,
      is_owner: true,
      has_instructions: true,
    }),
    account(),
    account({ id: "u_old", email: "old@example.invalid", name: "Old", suspended_at: "2026-11-10T00:00:00.000Z" }),
  ];
  client.listAccounts.mockResolvedValue(accounts);
  // The administration screen's own read: the same accounts, and whether
  // an invitation is an option on this host. Default: the setup-code flow.
  client.listAccountsOverview.mockResolvedValue({
    accounts,
    invitations: { available: false },
  });
  client.listOrganizations.mockResolvedValue(organizations);
  client.listApps.mockResolvedValue(apps);
  client.issueSetupCode.mockResolvedValue(ISSUED);
  client.inviteAccount.mockResolvedValue(undefined);
  client.listAdminEvents.mockResolvedValue([
    {
      id: "ev_1",
      actor: { id: "u_admin", email: "admin@example.invalid" },
      action: "user.create",
      target_kind: "user",
      target_id: "u_dev",
      created_at: "2026-11-20T10:00:00.000Z",
    },
  ]);
});

afterEach(async () => {
  await unmount();
});

describe("Accounts — the list", () => {
  it("shows each account with its standing, suspension and teams", async () => {
    await mountPage();
    await waitFor(() => container.textContent!.includes("dev@example.invalid"));

    expect(container.textContent).toContain("Ada");
    expect(container.textContent).toContain("Host administrator");
    expect(container.textContent).toContain("Administrator");
    expect(container.textContent).toContain("Host owner");
    expect(container.textContent).toContain("Suspended");
    expect(container.textContent).toContain("Acme (Member)");
  });

  it("keeps a team a fact, with a way into Settings → Teams", async () => {
    await mountPage();
    await waitFor(() => container.textContent!.includes("dev@example.invalid"));

    // The roster is not edited here; the team is named and opens where it is
    // managed.
    expect(row("u_dev").querySelector("select")).toBeNull();
    const team = Array.from(row("u_dev").querySelectorAll("button")).find(
      (element) => element.textContent?.trim() === "Acme",
    )!;
    expect(team).toBeTruthy();
    await act(async () => team.click());
    expect(navigated).toEqual(["/settings/teams/org_1"]);
  });
});

describe("Accounts — actions the host refuses", () => {
  it("is not offered where the host would always refuse it", async () => {
    await mountPage();
    await waitFor(() => container.textContent!.includes("dev@example.invalid"));

    const labels = (id: string) =>
      Array.from(container.querySelector('[data-account="' + id + '"]')!.querySelectorAll("button")).map(
        (element) => element.textContent?.trim(),
      );

    // The host owner cannot be suspended or deleted; a setup code is how a
    // host owner is handed over, so that one stays.
    expect(labels("u_admin")).not.toContain("Suspend");
    expect(labels("u_admin")).not.toContain("Delete");
    expect(labels("u_admin")).toContain("Issue setup code");
    // A suspended account cannot use a setup code; Resume is the action.
    expect(labels("u_old")).not.toContain("Issue setup code");
    expect(labels("u_old")).toContain("Resume");
  });
});

describe("Accounts — creating a person", () => {
  it("sends the chosen teams, roles and apps, then shows the setup code once", async () => {
    client.createAccount.mockResolvedValue(
      account({ id: "u_new", email: "new@example.invalid", name: "New", organizations: [] }),
    );
    await mountPage();
    await waitFor(() => container.textContent!.includes("dev@example.invalid"));

    await act(async () => buttonIn(container, "Create account").click());
    await act(async () => setInput(field('input[aria-label="Sign-in email address"]'), "new@example.invalid"));
    await act(async () => setInput(field('input[aria-label="Display name"]'), "New"));
    await act(async () => setInput(field('input[aria-label="Title"]'), "Designer"));
    // No team is chosen here: a team's roster belongs to Settings → Teams.
    expect(container.querySelector('input[aria-label="Acme"]')).toBeNull();
    expect(container.querySelector('select[aria-label="Role in Acme"]')).toBeNull();
    // Notes app.
    await act(async () => container.querySelector<HTMLInputElement>('input[aria-label="Notes"]')!.click());
    await act(async () => buttonIn(container, "Create account").click());
    await waitFor(() => container.textContent!.includes("CODE1234567890"));

    expect(client.createAccount).toHaveBeenCalledWith({
      email: "new@example.invalid",
      name: "New",
      title: "Designer",
      apps: ["cinst_1"],
    });
    expect(client.issueSetupCode).toHaveBeenCalledWith("u_new");

    // The URL and the code are both shown, with the expiry and a copy control.
    const panel = container.querySelector<HTMLElement>(".settings-setup-code")!;
    expect(panel.textContent).toContain(ISSUED.url);
    expect(panel.textContent).toContain(ISSUED.code);
    // The code is handed to the person, not mailed to the address.
    expect(panel.textContent).toContain(
      "Give this link and code to the person (new@example.invalid). It is shown once and is not stored on this device.",
    );
    expect(panel.textContent).not.toContain("Send this link and code");
    expect(panel.textContent).toContain(
      new Date(ISSUED.expires_at).toLocaleString("en"),
    );
    await act(async () => buttonIn(panel, "Copy").click());
    await flush();
    expect(writeText).toHaveBeenCalledWith(ISSUED.url);

    // Closing the panel loses the code: it was never written anywhere.
    await act(async () => buttonIn(panel, "Done").click());
    expect(container.textContent).not.toContain(ISSUED.code);
    expect(JSON.stringify(localStorage)).not.toContain(ISSUED.code);
    expect(JSON.stringify(sessionStorage)).not.toContain(ISSUED.code);
  });

  it("shows a refusal as its meaning", async () => {
    client.createAccount.mockRejectedValue(new SelfhostApiError("email_taken", 409));
    await mountPage();
    await waitFor(() => container.textContent!.includes("dev@example.invalid"));

    await act(async () => buttonIn(container, "Create account").click());
    await act(async () => setInput(field('input[aria-label="Sign-in email address"]'), "dev@example.invalid"));
    await act(async () => buttonIn(container, "Create account").click());
    await flush();

    expect(container.querySelector('[role="alert"]')?.textContent).toContain(
      "An account with that email address already exists.",
    );
    expect(container.textContent).not.toContain("email_taken");
  });
});

describe("Accounts — the address and what each App does with it", () => {
  const ruleApps: AdminApp[] = [
    {
      instance_id: "cinst_mail",
      name: "Mail",
      owner: { id: "u_admin", email: "admin@example.invalid" },
      members: [],
      organization: null,
      account_rule: { policy: "email", domain: "mail.ato.run" },
    },
    {
      instance_id: "cinst_chat",
      name: "Chat",
      owner: { id: "u_admin", email: "admin@example.invalid" },
      members: [],
      organization: null,
      account_rule: { policy: "email_local", domain: null },
    },
    {
      instance_id: "cinst_wiki",
      name: "Wiki",
      owner: { id: "u_admin", email: "admin@example.invalid" },
      members: [],
      organization: null,
      account_rule: { policy: "email", domain: "wiki.ato.run" },
    },
    {
      instance_id: "cinst_manual",
      name: "Manual",
      owner: { id: "u_admin", email: "admin@example.invalid" },
      members: [],
      organization: null,
      account_rule: null,
    },
  ];

  async function openCreateForm(): Promise<void> {
    await mountPage();
    await waitFor(() => container.textContent!.includes("dev@example.invalid"));
    await act(async () => buttonIn(container, "Create account").click());
  }

  function typeAddress(address: string): Promise<void> {
    return act(async () =>
      setInput(field('input[aria-label="Sign-in email address"]'), address),
    );
  }

  function choose(name: string): Promise<void> {
    return act(async () => {
      container.querySelector<HTMLInputElement>('input[aria-label="' + name + '"]')!.click();
    });
  }

  it("names the address as the sign-in address and says where codes go", async () => {
    await openCreateForm();

    expect(field('input[aria-label="Sign-in email address"]')).toBeTruthy();
    expect(container.textContent).toContain(
      "Sign-in codes are sent to this address. The first sign-in uses the link and code shown after the account is created.",
    );
  });

  it("says what each chosen App does with the typed address", async () => {
    client.listApps.mockResolvedValue(ruleApps);
    await openCreateForm();
    await typeAddress("alex@mail.ato.run");
    // Chosen apps are the ones that explain themselves; nothing chosen yet.
    expect(container.textContent).not.toContain("gets an account");
    expect(container.textContent).not.toContain("gets no automatic account");

    // email: the address itself is the App account.
    await choose("Mail");
    expect(container.textContent).toContain(
      "Mail gets an account for alex@mail.ato.run (created if missing)",
    );
    // email_local: the part before @ is the App's username.
    await choose("Chat");
    expect(container.textContent).toContain(
      "Chat gets an account with the username alex (created if missing)",
    );
    // Another domain: no automatic account, an administrator assigns one.
    await choose("Wiki");
    expect(container.textContent).toContain(
      "Wiki gets no automatic account (only wiki.ato.run addresses). An administrator assigns one.",
    );
    // No rule: the App adds nothing, and the name is not a rule sentence.
    await choose("Manual");
    expect(container.textContent).not.toContain("Manual gets");

    // The domain matches whatever its case, and the line keeps the typed address.
    await typeAddress("alex@MAIL.ATO.RUN");
    expect(container.textContent).toContain(
      "Mail gets an account for alex@MAIL.ATO.RUN (created if missing)",
    );

    // An address without a domain says nothing about any App.
    await typeAddress("alex");
    expect(container.textContent).not.toContain("gets an account");
    expect(container.textContent).not.toContain("gets no automatic account");

    // Unchecking the App takes its line away again.
    await typeAddress("alex@mail.ato.run");
    await choose("Mail");
    expect(container.textContent).not.toContain("Mail gets");
  });

  it("says nothing about an App from an API that does not state the rule", async () => {
    // An older host answers the App list without account_rule at all.
    const legacy = ruleApps.map((app) => {
      const copy: Partial<AdminApp> = { ...app };
      delete copy.account_rule;
      return copy as AdminApp;
    });
    client.listApps.mockResolvedValue(legacy);
    await openCreateForm();
    await typeAddress("alex@mail.ato.run");
    await choose("Mail");

    expect(container.textContent).not.toContain("gets an account");
    expect(container.textContent).not.toContain("gets no automatic account");
  });
});

describe("Accounts — the one-time setup code", () => {
  it("is shown only in this page's memory", async () => {
    await mountPage();
    await waitFor(() => container.textContent!.includes("dev@example.invalid"));

    await act(async () => buttonIn(row("u_dev"), "Issue setup code").click());
    await waitFor(() => container.textContent!.includes(ISSUED.code));
    expect(client.issueSetupCode).toHaveBeenCalledWith("u_dev");
    expect(JSON.stringify(localStorage)).not.toContain(ISSUED.code);

    // A reload starts with no code anywhere.
    await unmount();
    await mountPage();
    await waitFor(() => container.textContent!.includes("dev@example.invalid"));
    expect(container.textContent).not.toContain(ISSUED.code);
  });
});

describe("Accounts — editing", () => {
  it("updates a display name and title", async () => {
    client.updateAccountProfile.mockResolvedValue(account({ name: "Dev Two", title: "Lead" }));
    await mountPage();
    await waitFor(() => container.textContent!.includes("dev@example.invalid"));

    await act(async () => buttonIn(row("u_dev"), "Edit").click());
    await act(async () => setInput(row("u_dev").querySelector('input[aria-label="Display name"]')!, "Dev Two"));
    await act(async () => setInput(row("u_dev").querySelector('input[aria-label="Title"]')!, "Lead"));
    await act(async () => buttonIn(row("u_dev"), "Save").click());
    await flush();

    expect(client.updateAccountProfile).toHaveBeenCalledWith("u_dev", {
      name: "Dev Two",
      title: "Lead",
    });
    expect(container.textContent).toContain("Dev Two");
    expect(container.textContent).toContain("Lead");
  });

  it("writes instructions and keeps the 32 KiB limit visible", async () => {
    client.setAccountInstructions.mockResolvedValue(account({ has_instructions: true }));
    await mountPage();
    await waitFor(() => container.textContent!.includes("dev@example.invalid"));

    await act(async () => buttonIn(row("u_dev"), "Instructions").click());
    const editor = row("u_dev").querySelector<HTMLTextAreaElement>('textarea[aria-label="Instructions"]')!;
    await act(async () => setInput(editor, "# Job\nBe careful."));
    expect(row("u_dev").textContent).toContain("32768");
    await act(async () => buttonIn(row("u_dev"), "Save").click());
    await flush();

    expect(client.setAccountInstructions).toHaveBeenCalledWith("u_dev", "# Job\nBe careful.");
    expect(row("u_dev").textContent).toContain("Saved.");

    // Over the limit the save is refused before it is sent.
    await act(async () => setInput(editor, "x".repeat(32769)));
    expect(buttonIn(row("u_dev"), "Save").disabled).toBe(true);
  });
});

describe("Accounts — suspension", () => {
  it("suspends only after a confirmation that states the effect, and resumes again", async () => {
    client.suspendAccount.mockResolvedValue(
      account({ suspended_at: "2026-11-21T00:00:00.000Z" }),
    );
    client.resumeAccount.mockResolvedValue(account());
    await mountPage();
    await waitFor(() => container.textContent!.includes("dev@example.invalid"));

    await act(async () => buttonIn(row("u_dev"), "Suspend").click());
    expect(client.suspendAccount).not.toHaveBeenCalled();
    expect(row("u_dev").textContent).toContain(
      "They are signed out everywhere and cannot sign in until resumed.",
    );

    await act(async () => buttonIn(row("u_dev"), "Suspend account").click());
    await flush();
    expect(client.suspendAccount).toHaveBeenCalledWith("u_dev");
    expect(row("u_dev").textContent).toContain("Suspended");

    await act(async () => buttonIn(row("u_dev"), "Resume").click());
    await flush();
    expect(client.resumeAccount).toHaveBeenCalledWith("u_dev");
  });
});

describe("Accounts — administrator standing", () => {
  it("makes and removes an administrator, never the host owner", async () => {
    client.grantAdmin.mockResolvedValue(account({ is_admin: true }));
    client.revokeAdmin.mockResolvedValue(account());
    await mountPage();
    await waitFor(() => container.textContent!.includes("dev@example.invalid"));

    await act(async () => buttonIn(row("u_dev"), "Make admin").click());
    await flush();
    expect(client.grantAdmin).toHaveBeenCalledWith("u_dev");
    expect(row("u_dev").textContent).toContain("Administrator");

    await act(async () => buttonIn(row("u_dev"), "Remove admin").click());
    await flush();
    expect(client.revokeAdmin).toHaveBeenCalledWith("u_dev");
    // The host owner's standing is the installation's, not a role to toggle.
    expect(container.querySelector('[data-account="u_admin"]')!.textContent).not.toContain("Remove admin");
  });
});

describe("Accounts — deletion", () => {
  it("deletes only after a confirmation and shows the refusal reason", async () => {
    client.deleteAccount.mockRejectedValueOnce(new SelfhostApiError("owns_instance", 409));
    client.deleteAccount.mockResolvedValueOnce(undefined);
    await mountPage();
    await waitFor(() => container.textContent!.includes("dev@example.invalid"));

    await act(async () => buttonIn(row("u_dev"), "Delete").click());
    expect(client.deleteAccount).not.toHaveBeenCalled();
    expect(row("u_dev").textContent).toContain(
      "This permanently removes the account. Apps, teams and data it still owns must be settled first.",
    );
    await act(async () => buttonIn(row("u_dev"), "Delete account").click());
    await flush();
    expect(container.querySelector('[role="alert"]')?.textContent).toContain(
      "This account still owns an app. Remove the app before deleting the account.",
    );
    expect(container.querySelector('[data-account="u_dev"]')).not.toBeNull();

    await act(async () => buttonIn(row("u_dev"), "Delete account").click());
    await flush();
    expect(client.deleteAccount).toHaveBeenCalledTimes(2);
    expect(container.querySelector('[data-account="u_dev"]')).toBeNull();
  });
});

describe("Administration — apps", () => {
  const sharedApp: AdminApp = {
    instance_id: "cinst_1",
    name: "Notes",
    owner: { id: "u_admin", email: "admin@example.invalid" },
    members: [{ user_id: "u_dev", email: "dev@example.invalid", role: "editor" }],
    organization: { id: "org_1", name: "Acme" },
    account_rule: null,
  };

  it("shows the owner, the members and the team, and removes access", async () => {
    client.listApps.mockResolvedValue([sharedApp]);
    client.removeAppMember.mockResolvedValue(undefined);
    await mountPage();
    await waitFor(() => container.textContent!.includes("dev@example.invalid"));

    await act(async () => buttonIn(container, "Apps").click());
    await waitFor(() => container.textContent!.includes("Notes"));
    expect(container.textContent).toContain("admin@example.invalid");
    expect(container.textContent).toContain("Shared with Acme");

    // Team sharing is not an administrator control: the fact opens the team
    // where it is managed.
    expect(container.textContent).not.toContain("Unshare");
    expect(
      container.querySelector('select[aria-label="Share Notes with a team"]'),
    ).toBeNull();
    const teamFact = Array.from(container.querySelectorAll("button")).find(
      (element) => element.textContent?.trim() === "Shared with Acme",
    )!;
    expect(teamFact).toBeTruthy();
    await act(async () => teamFact.click());
    expect(navigated).toEqual(["/settings/teams/org_1"]);

    await act(async () => buttonIn(container, "Remove dev@example.invalid").click());
    await flush();
    expect(client.removeAppMember).toHaveBeenCalledWith("cinst_1", "u_dev");
  });

  it("adds a member and leaves team sharing to Settings → Teams", async () => {
    client.listApps.mockResolvedValue([
      {
        instance_id: "cinst_1",
        name: "Notes",
        owner: { id: "u_admin", email: "admin@example.invalid" },
        members: [],
        organization: null,
        account_rule: null,
      },
    ]);
    client.addAppMember.mockResolvedValue(undefined);
    await mountPage();
    await waitFor(() => container.textContent!.includes("dev@example.invalid"));

    await act(async () => buttonIn(container, "Apps").click());
    await waitFor(() => container.textContent!.includes("Notes"));
    expect(container.textContent).toContain("No members besides the owner.");
    expect(container.textContent).toContain("Not shared with a team.");
    // No team to choose and no share control in the administrator's area.
    expect(container.textContent).not.toContain("Choose a team");
    expect(
      container.querySelector('select[aria-label="Share Notes with a team"]'),
    ).toBeNull();
    expect(
      Array.from(container.querySelectorAll("button")).map((element) =>
        element.textContent?.trim(),
      ),
    ).not.toContain("Share");

    await act(async () =>
      setInput(
        container.querySelector<HTMLSelectElement>('select[aria-label="Add member to Notes"]')!,
        "u_dev",
        "change",
      ),
    );
    await act(async () => buttonIn(container, "Add member").click());
    await flush();
    expect(client.addAppMember).toHaveBeenCalledWith("cinst_1", "u_dev");
  });

  it("shows a load refusal as its meaning", async () => {
    client.listApps.mockResolvedValueOnce(apps).mockRejectedValueOnce(new Error("boom"));
    await mountPage();
    await waitFor(() => container.textContent!.includes("dev@example.invalid"));

    await act(async () => buttonIn(container, "Apps").click());
    await waitFor(() => container.textContent!.includes("Couldn’t load apps."));
  });
});

describe("Administration — activity", () => {
  it("lists who acted, what they did, on what, and when", async () => {
    await mountPage();
    await waitFor(() => container.textContent!.includes("dev@example.invalid"));

    await act(async () => buttonIn(container, "Activity").click());
    await waitFor(() => container.textContent!.includes("Created an account"));

    const entry = container.querySelector('[data-admin-event="ev_1"]')!;
    expect(entry.textContent).toContain("admin@example.invalid");
    expect(entry.textContent).toContain("Created an account");
    // The target is the account's own email, not the id the record kept.
    expect(entry.textContent).toContain("dev@example.invalid");
    expect(entry.textContent).not.toContain("user u_dev");
    expect(entry.textContent).toContain(
      new Date("2026-11-20T10:00:00.000Z").toLocaleString("en"),
    );
  });

  it("names the host's CLI as the actor and names app and team targets", async () => {
    client.listAdminEvents.mockResolvedValue([
      {
        id: "ev_2",
        actor: null,
        action: "library.set_sources",
        target_kind: "instance",
        target_id: "cinst_1",
        created_at: "2026-11-20T11:00:00.000Z",
      },
      {
        id: "ev_3",
        actor: null,
        action: "organization.add_member",
        target_kind: "organization",
        target_id: "org_1",
        created_at: "2026-11-20T11:05:00.000Z",
      },
    ]);
    await mountPage();
    await waitFor(() => container.textContent!.includes("dev@example.invalid"));

    await act(async () => buttonIn(container, "Activity").click());
    await waitFor(() => container.textContent!.includes("Changed additional sources"));

    const appEntry = container.querySelector('[data-admin-event="ev_2"]')!;
    // No actor is the host's own CLI — not an unnamed background process.
    expect(appEntry.textContent).toContain("Host CLI");
    expect(appEntry.textContent).not.toContain("Automation");
    // The app is named from the data the page already loaded.
    expect(appEntry.textContent).toContain("Changed additional sources");
    expect(appEntry.textContent).toContain("Notes");
    expect(appEntry.textContent).not.toContain("cinst_1");

    const teamEntry = container.querySelector('[data-admin-event="ev_3"]')!;
    // The team is named the same way; the unknown kinds keep their id.
    expect(teamEntry.textContent).toContain("Added a member to a team");
    expect(teamEntry.textContent).toContain("Acme");
    expect(teamEntry.textContent).not.toContain("org_1");
  });

  it("keeps the code and id of an action this build does not know", async () => {
    client.listAdminEvents.mockResolvedValue([
      {
        id: "ev_4",
        actor: { id: "u_admin", email: "admin@example.invalid" },
        action: "user.future_action",
        target_kind: "user",
        target_id: "u_unknown",
        created_at: "2026-11-20T12:00:00.000Z",
      },
    ]);
    await mountPage();
    await waitFor(() => container.textContent!.includes("dev@example.invalid"));

    await act(async () => buttonIn(container, "Activity").click());
    await waitFor(() => container.textContent!.includes("user.future_action"));

    const entry = container.querySelector('[data-admin-event="ev_4"]')!;
    expect(entry.textContent).toContain("user.future_action");
    expect(entry.textContent).toContain("u_unknown");
  });

  it("shows a load refusal as its meaning", async () => {
    client.listAdminEvents.mockRejectedValue(new Error("boom"));
    await mountPage();
    await waitFor(() => container.textContent!.includes("dev@example.invalid"));

    await act(async () => buttonIn(container, "Activity").click());
    await waitFor(() => container.textContent!.includes("Couldn’t load activity."));
  });
});

describe("Accounts — inviting by e-mail", () => {
  const mailApp: AdminApp = {
    instance_id: "cinst_mail",
    name: "Mail",
    owner: { id: "u_admin", email: "admin@example.invalid" },
    members: [],
    organization: null,
    account_rule: { policy: "email", domain: "mail.ato.run" },
  };

  function invitations(
    available: boolean,
    list: AdminAccount[] = [account()],
  ): void {
    client.listAccountsOverview.mockResolvedValue({
      accounts: list,
      invitations: { available },
    });
  }

  async function openCreateForm(): Promise<void> {
    await mountPage();
    await waitFor(() => container.textContent!.includes("dev@example.invalid"));
    await act(async () => buttonIn(container, "Create account").click());
  }

  function invitationCheckbox(): HTMLInputElement | null {
    return container.querySelector<HTMLInputElement>(
      'input[aria-label="Send an invitation e-mail"]',
    );
  }

  async function typeAddress(address: string): Promise<void> {
    await act(async () =>
      setInput(field('input[aria-label="Sign-in email address"]'), address),
    );
  }

  it("is offered by default, then sends one message instead of a setup code", async () => {
    invitations(true);
    client.createAccount.mockResolvedValue(
      account({ id: "u_new", email: "new@example.invalid", organizations: [] }),
    );
    await openCreateForm();
    await typeAddress("new@example.invalid");
    expect(invitationCheckbox()!.checked).toBe(true);
    expect(invitationCheckbox()!.disabled).toBe(false);

    await act(async () => buttonIn(container, "Create account").click());
    await waitFor(() =>
      container.textContent!.includes("Invitation sent to new@example.invalid."),
    );
    expect(client.createAccount).toHaveBeenCalledWith({ email: "new@example.invalid" });
    expect(client.inviteAccount).toHaveBeenCalledWith("u_new");
    // No code is issued unless the administrator asks for the alternative.
    expect(client.issueSetupCode).not.toHaveBeenCalled();
    expect(container.textContent).toContain(
      "Invitation sent to new@example.invalid. They sign in by entering this address on the sign-in page and using the code they receive.",
    );

    await act(async () => buttonIn(container, "Issue a link and code instead").click());
    await waitFor(() => container.textContent!.includes(ISSUED.code));
    expect(client.issueSetupCode).toHaveBeenCalledWith("u_new");
  });

  it("keeps today’s setup-code hand-over when the invitation is unticked", async () => {
    invitations(true);
    client.createAccount.mockResolvedValue(
      account({ id: "u_new", email: "new@example.invalid", organizations: [] }),
    );
    await openCreateForm();
    await typeAddress("new@example.invalid");
    await act(async () => invitationCheckbox()!.click());
    expect(invitationCheckbox()!.checked).toBe(false);

    await act(async () => buttonIn(container, "Create account").click());
    await waitFor(() => container.textContent!.includes(ISSUED.code));
    expect(client.inviteAccount).not.toHaveBeenCalled();
    expect(client.issueSetupCode).toHaveBeenCalledWith("u_new");
  });

  it("keeps the setup code for an address that cannot receive mail yet", async () => {
    invitations(true);
    client.listApps.mockResolvedValue([mailApp]);
    client.createAccount.mockResolvedValue(
      account({ id: "u_new", email: "alex@mail.ato.run", organizations: [] }),
    );
    await openCreateForm();
    await typeAddress("alex@mail.ato.run");
    // The address alone does not create a mailbox: a chosen App does.
    expect(invitationCheckbox()!.disabled).toBe(false);
    await act(async () => {
      container.querySelector<HTMLInputElement>('input[aria-label="Mail"]')!.click();
    });
    expect(invitationCheckbox()!.checked).toBe(false);
    expect(invitationCheckbox()!.disabled).toBe(true);
    expect(container.textContent).toContain(
      "This address can't receive mail yet, so the first sign-in uses the link and code shown after creation.",
    );

    await act(async () => buttonIn(container, "Create account").click());
    await waitFor(() => container.textContent!.includes(ISSUED.code));
    expect(client.inviteAccount).not.toHaveBeenCalled();
    expect(client.issueSetupCode).toHaveBeenCalledWith("u_new");
  });

  it("is not offered by a host that cannot send mail, nor for a new mailbox", async () => {
    invitations(false);
    await mountPage();
    await waitFor(() => container.textContent!.includes("dev@example.invalid"));
    // Today’s flow: the setup code is the hand-over, and there is nothing to
    // resend.
    expect(container.textContent).not.toContain("Resend invitation");
    await act(async () => buttonIn(container, "Create account").click());
    expect(invitationCheckbox()).toBeNull();
  });

  it("shows a refused invitation as its meaning and offers the setup code", async () => {
    invitations(true);
    client.createAccount.mockResolvedValue(
      account({ id: "u_new", email: "new@example.invalid", organizations: [] }),
    );
    client.inviteAccount.mockRejectedValueOnce(
      new SelfhostApiError("invite_delivery_failed", 502),
    );
    await openCreateForm();
    await typeAddress("new@example.invalid");
    await act(async () => buttonIn(container, "Create account").click());
    await flush();
    expect(container.querySelector('[role="alert"]')?.textContent).toContain(
      "The invitation could not be delivered. Hand over a link and code instead.",
    );
    expect(container.textContent).not.toContain("invite_delivery_failed");
    // The account exists; the alternative is one action away.
    await act(async () => buttonIn(container, "Issue a link and code instead").click());
    await waitFor(() => container.textContent!.includes(ISSUED.code));
    expect(client.issueSetupCode).toHaveBeenCalledWith("u_new");
  });

  it("resends from the row and shows the rate limit", async () => {
    invitations(true, [
      account({ id: "u_admin", email: "admin@example.invalid", is_admin: true, is_owner: true }),
      account(),
      account({ id: "u_old", email: "old@example.invalid", suspended_at: "2026-11-10T00:00:00.000Z" }),
    ]);
    await mountPage();
    await waitFor(() => container.textContent!.includes("dev@example.invalid"));
    await act(async () => buttonIn(row("u_dev"), "Resend invitation").click());
    await waitFor(() =>
      container.textContent!.includes("Invitation sent to dev@example.invalid."),
    );
    expect(client.inviteAccount).toHaveBeenCalledWith("u_dev");

    client.inviteAccount.mockRejectedValueOnce(
      new SelfhostApiError("invite_rate_limited", 429),
    );
    await act(async () => buttonIn(row("u_dev"), "Resend invitation").click());
    await flush();
    expect(container.querySelector('[role="alert"]')?.textContent).toContain(
      "An invitation went to this account recently. Try again in a few minutes.",
    );
    // A suspended account cannot be invited, and the control is not offered.
    expect(row("u_old").textContent).not.toContain("Resend invitation");
  });
});
describe("Accounts — who may see it", () => {
  it("renders nothing and reads nothing without an administrator session", async () => {
    await mountPage({ user: { id: "u1", email: "dev@example.invalid", is_admin: false }, expiresAt: null });
    await flush();
    expect(container.textContent).toBe("");
    expect(client.listAccounts).not.toHaveBeenCalled();
  });

  it("is offered in Settings only to an administrator", async () => {
    installExtensions(coreExtensions, selfhostExtensions([]));
    const session = (is_admin: boolean) => ({
      user: { id: "u1", email: "dev@example.invalid", is_admin },
      expiresAt: null,
    });
    const renderIndex = async (is_admin: boolean) => {
      container = document.createElement("div");
      document.body.appendChild(container);
      await act(async () => {
        root = createRoot(container);
        root.render(
          <SettingsIndex
            accountState={{ status: "signed_in", session: session(is_admin) }}
            onAccountSignIn={async () => ({ kind: "redirect" } as never)}
            onAccountSignOut={() => {}}
            onAccountSignedIn={() => {}}
            onOpenSection={() => {}}
          />,
        );
      });
      await flush();
    };

    await renderIndex(false);
    expect(container.textContent).toContain("Teams");
    expect(container.textContent).not.toContain("Administration");
    await unmount();

    // The administrator's reach is named for the role, not for the person's
    // own Account row: "Accounts" read as the same place twice.
    await renderIndex(true);
    expect(container.textContent).toContain("Administration");
    expect(container.textContent).not.toContain("Accounts");
    // Its description is translated, not the English source in a Japanese UI.
    expect(container.textContent).toContain(
      "People, apps and recent activity on this host.",
    );
  });
});
