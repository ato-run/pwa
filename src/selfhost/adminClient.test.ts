// The administrator's App list: how each App derives an account from an
// address is read defensively, so a host from an older build still lists its
// Apps and one that states an unknown rule cannot make the screen invent one.
import { afterEach, describe, expect, it, vi } from "vitest";

import { inviteAccount, listAccountsOverview, listApps } from "./adminClient";

afterEach(() => {
  vi.unstubAllGlobals();
});

const owner = { id: "u_admin", email: "admin@example.invalid" };

function app(overrides: Record<string, unknown> = {}) {
  return {
    instance_id: "cinst_1",
    name: "Mail",
    owner,
    members: [],
    organization: null,
    ...overrides,
  };
}

function respond(apps: unknown[]): void {
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ apps })));
}

describe("the administrator's App list", () => {
  it("reads each App's account rule", async () => {
    respond([
      app({ account_rule: { policy: "email", domain: "mail.ato.run" } }),
      app({
        instance_id: "cinst_2",
        name: "Chat",
        account_rule: { policy: "email_local", domain: null },
      }),
      app({ instance_id: "cinst_3", name: "Wiki", account_rule: null }),
    ]);

    await expect(listApps()).resolves.toMatchObject([
      { account_rule: { policy: "email", domain: "mail.ato.run" } },
      { account_rule: { policy: "email_local", domain: null } },
      { account_rule: null },
    ]);
  });

  it("keeps an App from an older API that does not state a rule", async () => {
    respond([app()]);

    const apps = await listApps();
    expect(apps).toHaveLength(1);
    expect(apps[0].account_rule).toBeNull();
  });

  it("does not invent a rule from a value it does not understand", async () => {
    respond([
      app({ account_rule: "email" }),
      app({ instance_id: "cinst_2", account_rule: { policy: "none", domain: null } }),
      app({ instance_id: "cinst_3", account_rule: { policy: "email", domain: "" } }),
      app({ instance_id: "cinst_4", account_rule: { policy: "email", domain: 42 } }),
      app({ instance_id: "cinst_5", account_rule: { policy: "email" } }),
    ]);

    const apps = await listApps();
    expect(apps.map((entry) => entry.account_rule)).toEqual([
      null,
      null,
      null,
      null,
      null,
    ]);
  });
});

function account(overrides: Record<string, unknown> = {}) {
  return {
    id: "u_dev",
    email: "dev@example.invalid",
    name: "Dev",
    title: null,
    is_admin: false,
    is_owner: false,
    suspended_at: null,
    created_at: "2026-11-01T00:00:00.000Z",
    has_instructions: false,
    organizations: [],
    ...overrides,
  };
}

function respondWith(body: unknown): void {
  vi.stubGlobal("fetch", vi.fn(async () => Response.json(body)));
}

describe("the administrator's account list", () => {
  it("reads the accounts and whether invitations can arrive", async () => {
    respondWith({ users: [account()], invitations: { available: true } });

    const overview = await listAccountsOverview();
    expect(overview.accounts.map((entry) => entry.email)).toEqual(["dev@example.invalid"]);
    expect(overview.invitations).toEqual({ available: true });
  });

  it("treats a host that does not state invitations as unable to send one", async () => {
    // An older host answers the account list without the field at all: the
    // screen then keeps today's setup-code flow instead of inventing mail.
    respondWith({ users: [account()] });

    const overview = await listAccountsOverview();
    expect(overview.accounts).toHaveLength(1);
    expect(overview.invitations).toEqual({ available: false });
  });

  it("does not invent availability from a value it does not understand", async () => {
    for (const invitations of [
      { available: "yes" },
      { available: 1 },
      { enabled: true },
      "available",
    ]) {
      respondWith({ users: [], invitations });
      await expect(listAccountsOverview()).resolves.toMatchObject({
        invitations: { available: false },
      });
    }
  });
});

describe("inviting an account", () => {
  it("posts to the account's invite route", async () => {
    const fetchMock = vi.fn(async () => Response.json({ email: "dev@example.invalid" }));
    vi.stubGlobal("fetch", fetchMock);

    await inviteAccount("u_dev");
    expect(fetchMock).toHaveBeenCalledWith(
      "/v1/selfhost/admin/users/u_dev/invite",
      expect.objectContaining({ method: "POST", body: "{}" }),
    );
  });

  it("raises the host's refusal as its code", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({ error: "invite_unavailable" }, { status: 409 })),
    );

    await expect(inviteAccount("u_dev")).rejects.toMatchObject({
      code: "invite_unavailable",
      status: 409,
    });
  });
});
