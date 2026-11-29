// @vitest-environment jsdom
//
// The team settings screen: any member reads the team; an owner or admin also
// changes its name, roster, shared apps and the members' in-app accounts. The
// API's refusals are shown as their meaning (a person cannot act on
// "last_owner"). A plain member gets the same facts without the controls.
//
// Settings -> Teams is the one place a team is managed: its list is the
// section, and one team is that section's sub-path (/settings/teams/:id), drawn
// inside the same settings layout with the list as its way back.
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const client = vi.hoisted(() => ({
  readTeam: vi.fn(),
  renameTeam: vi.fn(),
  addTeamMember: vi.fn(),
  setTeamMemberRole: vi.fn(),
  removeTeamMember: vi.fn(),
  shareTeamApp: vi.fn(),
  unshareTeamApp: vi.fn(),
  listTeamAppAccounts: vi.fn(),
  setTeamAppAccount: vi.fn(),
  clearTeamAppAccount: vi.fn(),
}));
vi.mock("./teamClient", async () => {
  const actual = await vi.importActual<typeof import("./teamClient")>("./teamClient");
  return { ...actual, ...client };
});
const store = vi.hoisted(() => ({
  instances: [] as unknown[],
}));
vi.mock("@/components/personal-apps/myAppsStore", () => ({
  adoptMyAppsUser: vi.fn(),
  refreshMyApps: vi.fn(async () => {}),
  useMyApps: () => ({
    userId: "u1",
    instances: store.instances,
    savedAt: 0,
    refreshing: false,
    error: null,
  }),
}));
const spacesMock = vi.hoisted(() => vi.fn());
vi.mock("./spacesClient", () => ({ listSelfhostSpaces: () => spacesMock() }));

import { SelfhostApiError } from "./selfhostApi";
import TeamSettingsPage from "./TeamSettingsPage";
import TeamsSettings from "./TeamsSettings";
import { normalizeTeamView, type TeamView } from "./teamClient";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const session = { user: { id: "u1", email: "owner@example.invalid" }, expiresAt: null };

function team(overrides: Partial<TeamView> = {}): TeamView {
  return {
    id: "org_1",
    name: "Acme",
    my_role: "owner",
    members: [
      { user_id: "u1", email: "owner@example.invalid", name: "Owner", image: null, role: "owner" },
      { user_id: "u2", email: "dev@example.invalid", name: "Dev", image: null, role: "member" },
    ],
    apps: [{ instance_id: "cinst_team", name: "Team Notes", owner_user_id: "u1" }],
    ...overrides,
  };
}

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

async function renderTeam(): Promise<void> {
  container = document.createElement("div");
  document.body.appendChild(container);
  await act(async () => {
    root = createRoot(container);
    root.render(
      <TeamSettingsPage
        teamId="org_1"
        session={session}
        onNavigate={(route) => navigated.push(route)}
      />,
    );
  });
  await flush();
}

async function renderTeamsSettings(): Promise<void> {
  container = document.createElement("div");
  document.body.appendChild(container);
  await act(async () => {
    root = createRoot(container);
    root.render(<TeamsSettings navigate={(route) => navigated.push(route)} />);
  });
  await flush();
}

function button(text: string): HTMLButtonElement {
  const found = Array.from(container.querySelectorAll("button")).find(
    (element) => element.textContent?.trim() === text,
  );
  if (!found) throw new Error("no button " + text);
  return found as HTMLButtonElement;
}

function input(label: string): HTMLInputElement {
  const found = container.querySelector<HTMLInputElement>('input[aria-label="' + label + '"]');
  if (!found) throw new Error("no input " + label);
  return found;
}

function select(label: string): HTMLSelectElement {
  const found = container.querySelector<HTMLSelectElement>('select[aria-label="' + label + '"]');
  if (!found) throw new Error("no select " + label);
  return found;
}

function optionLabels(element: HTMLSelectElement): string[] {
  return Array.from(element.options).map((option) => option.textContent?.trim() ?? "");
}

beforeEach(() => {
  vi.clearAllMocks();
  navigated = [];
  store.instances = [
    { instance_id: "cinst_mine", display_name: "Mine", role: "owner" },
    { instance_id: "cinst_team", display_name: "Team Notes", role: "editor" },
  ];
  client.readTeam.mockResolvedValue(team());
  client.listTeamAppAccounts.mockResolvedValue([
    { user_id: "u1", email: "owner@example.invalid", account: null },
    { user_id: "u2", email: "dev@example.invalid", account: "dev" },
  ]);
  spacesMock.mockResolvedValue([
    { organization_id: "org_1", name: "Acme", slug: "acme", role: "owner" },
    { organization_id: "org_2", name: "Beta", slug: "beta", role: "member" },
  ]);
});

afterEach(() => {
  act(() => root?.unmount());
  root = null;
  container?.remove();
});

describe("team settings — a manager", () => {
  it("is drawn inside the settings layout, with the team list as its way back", async () => {
    await renderTeam();
    await waitFor(() => container.textContent!.includes("Acme"));

    // The same settings page shell the sections use, not a screen of its own.
    const page = container.querySelector(".settings-page")!;
    expect(page).toBeTruthy();
    expect(page.querySelector("h1")?.textContent).toBe("Acme");
    // One step back is Settings -> Teams, where this screen now lives.
    await act(async () => button("Teams").click());
    expect(navigated).toEqual(["/settings/teams"]);
  });

  it("shows the team, its roster and its shared apps", async () => {
    await renderTeam();
    await waitFor(() => container.textContent!.includes("Acme"));

    expect(container.textContent).toContain("Members");
    expect(container.textContent).toContain("Dev");
    expect(container.textContent).toContain("dev@example.invalid");
    expect(container.textContent).toContain("Team Notes");
    // Renaming and adding are offered to this owner.
    expect(input("Team name")).toBeTruthy();
    expect(input("Email address")).toBeTruthy();
  });

  it("saves a new team name", async () => {
    client.renameTeam.mockResolvedValue(team({ name: "Acme 2" }));
    await renderTeam();
    await waitFor(() => container.textContent!.includes("Acme"));

    const name = input("Team name");
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
      setter.call(name, "Acme 2");
      name.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => button("Save").click());
    await flush();

    expect(client.renameTeam).toHaveBeenCalledWith("org_1", "Acme 2");
    expect(container.textContent).toContain("Team name saved.");
  });

  it("adds a member by email with the chosen role, offering owner only to an owner", async () => {
    client.addTeamMember.mockResolvedValue(team());
    await renderTeam();
    await waitFor(() => container.textContent!.includes("Acme"));

    expect(optionLabels(select("Role"))).toEqual(["Member", "Admin", "Owner"]);

    const email = input("Email address");
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
      setter.call(email, "new@example.invalid");
      email.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => button("Add member").click());
    await flush();

    expect(client.addTeamMember).toHaveBeenCalledWith("org_1", "new@example.invalid", "member");
  });

  it("removes a member only after a confirmation that states the effect", async () => {
    client.removeTeamMember.mockResolvedValue(undefined);
    await renderTeam();
    await waitFor(() => container.textContent!.includes("Dev"));

    const devRow = Array.from(
      container.querySelectorAll<HTMLElement>(".settings-action-row"),
    ).find((row) => row.textContent?.includes("Dev"))!;
    const remove = Array.from(devRow.querySelectorAll("button")).find(
      (element) => element.textContent?.trim() === "Remove",
    )!;
    await act(async () => remove.click());
    // Nothing has happened yet, and the effect is stated.
    expect(client.removeTeamMember).not.toHaveBeenCalled();
    expect(container.textContent).toContain(
      "They lose access to this team’s apps. This cannot be undone.",
    );

    await act(async () => button("Remove member").click());
    await flush();

    expect(client.removeTeamMember).toHaveBeenCalledWith("org_1", "u2");
  });

  it("shares an app the viewer owns and unshares with a confirmation", async () => {
    client.shareTeamApp.mockResolvedValue(team());
    client.unshareTeamApp.mockResolvedValue(undefined);
    await renderTeam();
    await waitFor(() => container.textContent!.includes("Acme"));

    // The already-shared app is not offered again; the viewer's other owned app is.
    const choices = optionLabels(select("App to share"));
    expect(choices).toContain("Mine");
    expect(choices).not.toContain("Team Notes");

    await act(async () => {
      const app = select("App to share");
      const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!.set!;
      setter.call(app, "cinst_mine");
      app.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await act(async () => button("Share with team").click());
    await flush();
    expect(client.shareTeamApp).toHaveBeenCalledWith("org_1", "cinst_mine");

    await act(async () => button("Unshare").click());
    expect(client.unshareTeamApp).not.toHaveBeenCalled();
    expect(container.textContent).toContain(
      "Members lose access to this app through the team.",
    );
    await act(async () => button("Unshare").click());
    await flush();
    expect(client.unshareTeamApp).toHaveBeenCalledWith("org_1", "cinst_team");
  });

  it("sets and clears a member's app account", async () => {
    client.setTeamAppAccount.mockResolvedValue(undefined);
    client.clearTeamAppAccount.mockResolvedValue(undefined);
    await renderTeam();
    await waitFor(() => container.textContent!.includes("Acme"));

    await act(async () => button("Accounts").click());
    await waitFor(() => container.textContent!.includes("No app account set."));
    // The linked member's account is shown and is cleared, not edited.
    expect(container.textContent).toContain("dev");

    const field = input("App account for owner@example.invalid");
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
      setter.call(field, "owner");
      field.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => button("Set account").click());
    await flush();
    expect(client.setTeamAppAccount).toHaveBeenCalledWith("org_1", "cinst_team", "u1", "owner");

    await act(async () => button("Clear").click());
    await flush();
    expect(client.clearTeamAppAccount).toHaveBeenCalledWith("org_1", "cinst_team", "u2");
  });

  it("shows a refusal as its meaning", async () => {
    client.setTeamMemberRole.mockRejectedValue(new SelfhostApiError("last_owner", 409));
    await renderTeam();
    await waitFor(() => container.textContent!.includes("Dev"));

    const role = select("Role for Owner");
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!.set!;
      setter.call(role, "admin");
      role.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await flush();

    const alert = container.querySelector('[role="alert"]');
    expect(alert?.textContent).toContain("A team needs at least one owner.");
    expect(container.textContent).not.toContain("last_owner");
  });
});

describe("team settings — pictures", () => {
  it("keeps each member's account picture from the team response", () => {
    const view = normalizeTeamView({
      team: {
        id: "org_1",
        name: "Acme",
        my_role: "owner",
        members: [
          { user_id: "u1", email: "owner@example.invalid", name: "Owner", role: "owner", image: "/v1/account/image/u1" },
          { user_id: "u2", email: "dev@example.invalid", name: "Dev", role: "member" },
        ],
        apps: [],
      },
    });
    expect(view.members.map((member) => member.image)).toEqual([
      "/v1/account/image/u1",
      null,
    ]);
  });

  it("draws each member's picture, and the initial when the roster has none", async () => {
    client.readTeam.mockResolvedValue(
      team({
        members: [
          { user_id: "u1", email: "owner@example.invalid", name: "Owner", image: "/v1/account/image/u1", role: "owner" },
          { user_id: "u2", email: "dev@example.invalid", name: "Dev", image: null, role: "member" },
        ],
      }),
    );
    await renderTeam();
    await waitFor(() => container.textContent!.includes("Dev"));

    const avatars = Array.from(
      container.querySelectorAll<HTMLElement>(".settings-member-avatar"),
    );
    expect(avatars).toHaveLength(2);
    expect(avatars[0].querySelector("img")?.getAttribute("src")).toBe(
      "/v1/account/image/u1",
    );
    // No picture: the same initial the header uses for that person.
    expect(avatars[1].querySelector("img")).toBeNull();
    expect(avatars[1].textContent).toBe("D");
  });
});

describe("team settings — a plain member", () => {
  it("reads the team without any control", async () => {
    client.readTeam.mockResolvedValue(team({ my_role: "member" }));
    await renderTeam();
    await waitFor(() => container.textContent!.includes("Acme"));

    expect(container.textContent).toContain("Dev");
    expect(container.textContent).toContain("Team Notes");
    expect(container.textContent).toContain("Only this team’s owners and admins can manage it.");
    expect(container.querySelector("input")).toBeNull();
    expect(container.querySelector("select")).toBeNull();
    for (const text of ["Add member", "Remove", "Unshare", "Accounts", "Share with team"]) {
      expect(Array.from(container.querySelectorAll("button")).map((b) => b.textContent?.trim())).not.toContain(text);
    }
    // No manager-only request was made.
    expect(client.listTeamAppAccounts).not.toHaveBeenCalled();
  });
});

describe("team settings — an admin who is not an owner", () => {
  it("offers no owner role and does not let an admin change an owner", async () => {
    client.readTeam.mockResolvedValue(team({ my_role: "admin" }));
    await renderTeam();
    await waitFor(() => container.textContent!.includes("Acme"));

    expect(optionLabels(select("Role"))).toEqual(["Member", "Admin"]);
    expect(optionLabels(select("Role for Dev"))).toEqual(["Admin", "Member"]);
    // The owner row is stated, not silently missing controls.
    expect(container.textContent).toContain("Only an owner can change an owner.");
    expect(container.querySelector('select[aria-label="Role for Owner"]')).toBeNull();
  });
});

describe("Settings → Teams", () => {
  it("lists only the teams the viewer owns or administers and opens one", async () => {
    await renderTeamsSettings();
    await waitFor(() => container.textContent!.includes("Acme"));

    expect(container.textContent).toContain("Acme");
    expect(container.textContent).not.toContain("Beta");

    const row = Array.from(container.querySelectorAll("button")).find((element) =>
      element.textContent?.includes("Acme"),
    );
    await act(async () => row!.click());
    // A sub-path of the settings section, not the API path a page load would
    // 404 on.
    expect(navigated).toEqual(["/settings/teams/org_1"]);
  });

  it("says so when the viewer manages no team", async () => {
    spacesMock.mockResolvedValue([
      { organization_id: "org_2", name: "Beta", slug: "beta", role: "member" },
    ]);
    await renderTeamsSettings();
    await waitFor(() => container.textContent!.includes("You don’t own or administer any team."));
    expect(container.textContent).not.toContain("Beta");
  });
});
