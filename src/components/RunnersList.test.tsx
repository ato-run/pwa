// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { act } from "react";
import { RunnersApiClient, type RunnerUsage } from "../api/runnersClient";
import RunnersList from "./RunnersList";
import type { AccountAuthState } from "../auth/accountTypes";

const BASE = "https://api.test.run";
const SIGNED_IN: AccountAuthState = {
  status: "signed_in",
  session: { user: { id: "u1", email: "demo@ato.run" } },
};

let container: HTMLDivElement;
let root: Root | null = null;

beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
});

afterEach(() => {
  act(() => {
    root?.unmount();
  });
  container.remove();
});

function clientReturning(runners: unknown[]): RunnersApiClient {
  const fetchImpl = vi.fn().mockResolvedValue({
    ok: true,
    status: 200,
    json: () => Promise.resolve({ runners }),
  } as Response);
  return new RunnersApiClient({ baseUrl: BASE, fetchImpl });
}

function runner(over: Record<string, unknown> = {}) {
  return {
    id: "01RUNNER",
    display_name: "OCI A1",
    kind: "connected_runner",
    os: "linux",
    arch: "aarch64",
    capabilities: ["linux"],
    public_base_url: null,
    status: "active",
    online: true,
    last_seen_at: "2026-06-10T00:00:00.000Z",
    created_at: "2026-06-10 00:00:00",
    ...over,
  };
}

// Stateful client: GET returns the current list; POST /archive drops the device
// (the API default omits archived) so a reload reflects the removal.
function statefulClient(initial: Array<Record<string, unknown>>): RunnersApiClient {
  let list = [...initial];
  const fetchImpl = vi.fn().mockImplementation((url: string) => {
    const u = String(url);
    const m = u.match(/\/v1\/runners\/([^/]+)\/archive$/);
    if (m) {
      const id = m[1];
      list = list.filter((r) => r.id !== id);
      return Promise.resolve({
        ok: true,
        status: 200,
        json: () => Promise.resolve({ ok: true, runner: { id, status: "revoked" } }),
      } as Response);
    }
    return Promise.resolve({
      ok: true,
      status: 200,
      json: () => Promise.resolve({ runners: list }),
    } as Response);
  });
  return new RunnersApiClient({ baseUrl: BASE, fetchImpl });
}

async function render(client: RunnersApiClient) {
  await act(async () => {
    root = createRoot(container);
    root.render(
      createElement(RunnersList, {
        client,
        accountState: SIGNED_IN,
        onAccountSignIn: vi.fn(),
      }),
    );
  });
  await act(async () => {
    await new Promise((r) => setTimeout(r, 5));
  });
}

function text() {
  return container.textContent ?? "";
}

function buttons() {
  return Array.from(container.querySelectorAll("button"));
}

describe("RunnersList", () => {
  it("empty_state_shows_connect_guide_not_dead_end", async () => {
    await render(clientReturning([]));
    // Zero runners → guide the user through the current worker enrollment.
    expect(text()).toContain("Create enrollment code");
    expect(text()).toContain("ato-connected-realization-worker");
    expect(text()).not.toContain("ato runner login");
    expect(text()).not.toContain("No runners enrolled yet");
  });

  it("mints an enrollment code through the shared runners client", async () => {
    const calls: string[] = [];
    const fetchImpl = vi.fn().mockImplementation((url: string) => {
      const u = String(url);
      calls.push(u);
      if (u.endsWith("/v1/runners/attach-enrollments")) {
        return Promise.resolve({
          ok: true,
          status: 201,
          json: () =>
            Promise.resolve({
              enrollment_id: "enr_1",
              enrollment_token: "ato_enr_once",
              expires_at: "2026-11-03T00:22:15.000Z",
            }),
        } as Response);
      }
      return Promise.resolve({
        ok: true,
        status: 200,
        json: () => Promise.resolve({ runners: [] }),
      } as Response);
    });
    await render(new RunnersApiClient({ baseUrl: BASE, fetchImpl }));
    const create = buttons().find((b) => b.textContent === "Create enrollment code");
    expect(create).toBeTruthy();
    await act(async () => {
      create!.click();
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 5));
    });
    expect(calls.some((u) => u.endsWith("/v1/runners/attach-enrollments"))).toBe(true);
    expect(
      container.querySelector<HTMLInputElement>("#runner-enrollment-token")?.value,
    ).toBe("ato_enr_once");
  });

  it("with_runners_hides_guide_behind_connect_a_new_runner_toggle", async () => {
    await render(clientReturning([runner()]));
    expect(text()).toContain("OCI A1");
    // Guide is collapsed when devices already exist (the worker steps are guide-only).
    expect(text()).not.toContain("ato-connected-realization-worker");
    const toggle = buttons().find((b) => b.textContent === "Connect a new runner");
    expect(toggle).toBeTruthy();
    await act(async () => {
      toggle!.click();
    });
    expect(text()).toContain("ato-connected-realization-worker");
  });

  it("active_shown_by_default_revoked_behind_show_revoked_toggle", async () => {
    await render(
      clientReturning([
        runner(),
        runner({ id: "01REV", display_name: "Ghost", status: "revoked", online: false }),
      ]),
    );
    // Active visible; revoked hidden until the toggle.
    expect(text()).toContain("OCI A1");
    expect(text()).not.toContain("Ghost");
    const toggle = buttons().find((b) => b.textContent === "Show revoked (1)");
    expect(toggle).toBeTruthy();
    await act(async () => {
      toggle!.click();
    });
    expect(text()).toContain("Ghost");
    // Revoked rows offer Archive (not Revoke).
    expect(buttons().some((b) => b.textContent === "Archive")).toBe(true);
  });

  it("archive_revoked_removes_it_from_the_list", async () => {
    await render(
      statefulClient([
        runner(),
        runner({ id: "01REV", display_name: "Ghost", status: "revoked", online: false }),
      ]),
    );
    await act(async () => {
      buttons().find((b) => b.textContent === "Show revoked (1)")!.click();
    });
    expect(text()).toContain("Ghost");
    await act(async () => {
      buttons().find((b) => b.textContent === "Archive")!.click();
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 5));
    });
    // After archive + reload, the archived device is gone (API omits archived).
    expect(text()).not.toContain("Ghost");
  });

  it("shows the ato version and an Update button when an update is available", async () => {
    const calls: string[] = [];
    const fetchImpl = vi.fn().mockImplementation((url: string) => {
      const u = String(url);
      if (u.endsWith("/update")) {
        calls.push(u);
        return Promise.resolve({
          ok: true,
          status: 200,
          json: () => Promise.resolve({ ok: true, minimum_version: "0.7.0" }),
        } as Response);
      }
      return Promise.resolve({
        ok: true,
        status: 200,
        json: () =>
          Promise.resolve({
            runners: [runner({ agent_version: "0.5.5", update_available: true })],
          }),
      } as Response);
    });
    const client = new RunnersApiClient({ baseUrl: BASE, fetchImpl });
    await render(client);

    expect(text()).toContain("ato v0.5.5");
    expect(text()).toContain("update available");
    const updateBtn = buttons().find((b) => b.textContent === "Update");
    expect(updateBtn).toBeTruthy();

    await act(async () => {
      updateBtn!.click();
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 5));
    });
    expect(calls.some((u) => u.endsWith("/v1/runners/01RUNNER/update"))).toBe(true);
  });

  it("shows a disabled 'Update requested' state while a request is pending", async () => {
    await render(
      clientReturning([
        runner({ agent_version: "0.5.5", update_requested_version: "0.7.0" }),
      ]),
    );
    expect(text()).toContain("update to latest requested (≥ v0.7.0)");
    const btn = buttons().find((b) => b.textContent === "Update requested");
    expect(btn).toBeTruthy();
    expect((btn as HTMLButtonElement).disabled).toBe(true);
  });

  it("shows a legacy runner (no version) as update-manually with no Update button", async () => {
    // A runner that predates self-update reports no agent_version; it ignores the
    // directive, so offer no button — just say to update it manually.
    await render(clientReturning([runner({ agent_version: null })]));
    expect(text()).toContain("Legacy runner — update manually");
    expect(buttons().some((b) => b.textContent === "Update")).toBe(false);
  });

  it("offers_no_hard_delete", async () => {
    await render(
      clientReturning([
        runner({ id: "01REV", display_name: "Ghost", status: "revoked", online: false }),
      ]),
    );
    const toggle = buttons().find((b) => b.textContent?.startsWith("Show revoked"));
    if (toggle) {
      await act(async () => {
        toggle.click();
      });
    }
    expect(buttons().some((b) => /delete/i.test(b.textContent ?? ""))).toBe(false);
  });
});

// ─── Owner runner controls (VITE_OWNER_RUNNER_CONTROLS, default OFF) ─────────
const USAGE: RunnerUsage = {
  drained_at: null,
  active_leases: 2,
  surface: "remote",
  management_kind: "user_managed",
};

function jsonOk(body: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: () => Promise.resolve(body),
  } as Response;
}

/** A client whose /usage* routes behave like ato-api's owner controls. */
function ownerClient(
  options: {
    runners?: Array<Record<string, unknown>>;
    usage?: Record<string, unknown>;
    failUsage?: boolean;
  } = {},
): { client: RunnersApiClient; calls: string[] } {
  const calls: string[] = [];
  let usage = { ...USAGE, ...(options.usage ?? {}) };
  const fetchImpl = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
    const u = String(url);
    calls.push(`${init?.method ?? "GET"} ${u}`);
    if (u.endsWith("/usage/drain")) {
      usage = { ...usage, drained_at: "2026-11-03T00:00:00.000Z" };
      return Promise.resolve(jsonOk(usage));
    }
    if (u.endsWith("/usage/undrain")) {
      usage = { ...usage, drained_at: null };
      return Promise.resolve(jsonOk(usage));
    }
    if (u.endsWith("/usage/stop")) {
      return Promise.resolve(
        jsonOk({ ok: true, stop_requested: 1, lease_ids: ["l1"], not_stoppable: 0 }),
      );
    }
    if (u.endsWith("/usage")) {
      return Promise.resolve(
        options.failUsage
          ? jsonOk({ error: "not_found", message: "Endpoint not found" }, 404)
          : jsonOk(usage),
      );
    }
    return Promise.resolve(jsonOk({ runners: options.runners ?? [runner()] }));
  });
  return { calls, client: new RunnersApiClient({ baseUrl: BASE, fetchImpl }) };
}

describe("RunnersList owner runner controls", () => {
  afterEach(() => {
    import.meta.env.VITE_OWNER_RUNNER_CONTROLS = "false";
  });

  it("flag OFF (default) renders no drain/stop controls and reads no usage", async () => {
    const { client, calls } = ownerClient();
    await render(client);

    expect(text()).toContain("OCI A1");
    expect(text()).not.toContain("Surface:");
    expect(buttons().some((b) => b.textContent === "Drain")).toBe(false);
    expect(buttons().some((b) => b.textContent === "Undrain")).toBe(false);
    expect(buttons().some((b) => b.textContent === "Stop usage")).toBe(false);
    expect(calls.some((call) => call.includes("/usage"))).toBe(false);
  });

  it("flag ON shows the Surface label, the running count and both controls", async () => {
    import.meta.env.VITE_OWNER_RUNNER_CONTROLS = "true";
    const { client } = ownerClient();
    await render(client);

    expect(text()).toContain("Surface: Remote");
    expect(text()).toContain("2 running");
    expect(buttons().some((b) => b.textContent === "Drain")).toBe(true);
    expect(buttons().some((b) => b.textContent === "Stop usage")).toBe(true);
  });

  it("flag ON: Drain stops new assignments and the row flips to Undrain", async () => {
    import.meta.env.VITE_OWNER_RUNNER_CONTROLS = "true";
    const { client, calls } = ownerClient();
    await render(client);

    await act(async () => {
      buttons().find((b) => b.textContent === "Drain")!.click();
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 5));
    });

    expect(calls).toContainEqual(
      expect.stringContaining("/v1/runners/01RUNNER/usage/drain"),
    );
    expect(text()).toContain("Drained — no new runs are assigned here");
    expect(buttons().some((b) => b.textContent === "Undrain")).toBe(true);
    expect(buttons().some((b) => b.textContent === "Drain")).toBe(false);
  });

  it("flag ON: Stop usage confirms, requests the stop, then reloads", async () => {
    import.meta.env.VITE_OWNER_RUNNER_CONTROLS = "true";
    const confirmSpy = vi.spyOn(window, "confirm").mockReturnValue(true);
    const { client, calls } = ownerClient();
    await render(client);
    const listReads = calls.filter((call) => call === `GET ${BASE}/v1/runners`).length;

    await act(async () => {
      buttons().find((b) => b.textContent === "Stop usage")!.click();
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 5));
    });

    expect(confirmSpy).toHaveBeenCalled();
    expect(calls).toContainEqual(
      expect.stringContaining("/v1/runners/01RUNNER/usage/stop"),
    );
    // The row reloads after the request instead of claiming the runs are gone.
    expect(
      calls.filter((call) => call === `GET ${BASE}/v1/runners`).length,
    ).toBeGreaterThan(listReads);
    confirmSpy.mockRestore();
  });

  it("flag ON: an unreadable usage leaves that runner without controls (fail closed)", async () => {
    import.meta.env.VITE_OWNER_RUNNER_CONTROLS = "true";
    const { client } = ownerClient({ failUsage: true });
    await render(client);

    expect(text()).toContain("OCI A1");
    expect(text()).not.toContain("Surface:");
    expect(buttons().some((b) => b.textContent === "Drain")).toBe(false);
    expect(buttons().some((b) => b.textContent === "Stop usage")).toBe(false);
  });
});

const ERASURE_NOTE =
  "A deletion request is recorded for each store, but physical erasure is not guaranteed: encrypted backups, edge caches and copies already moved off the Runner may keep the data until their own retention ends.";

/** ImportMetaEnv declares the flag readonly (build-time), so tests flip it
 *  through a mutable view of the same object. */
function setDataOptInFlag(on: boolean) {
  const environment = import.meta.env as unknown as Record<
    string,
    string | undefined
  >;
  if (on) environment.VITE_RUNNER_DATA_OPTIN = "true";
  else delete environment.VITE_RUNNER_DATA_OPTIN;
}

function policyFixture(over: Record<string, unknown> = {}) {
  return {
    runner_id: "01RUNNER",
    opt_in: false,
    log_opt_in: false,
    retention_days: null,
    storage_backend: "local",
    encryption_key_ref: null,
    updated_at: null,
    effective: {
      allow_local_execution: true,
      allow_central_upload: false,
      allow_diagnostics: false,
      allow_backup: false,
      deletion: { status: "not_required", physical_erasure_guaranteed: false },
      reasons: ["opt_in_required"],
    },
    ...over,
  };
}

/** A client that serves the runner list AND the data-policy surface. */
function dataPolicyClient(list: Array<Record<string, unknown>> = [runner()]) {
  let policy = policyFixture();
  const calls: Array<{ url: string; method: string; body?: string }> = [];
  const fetchImpl = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
    const u = String(url);
    const method = init?.method ?? "GET";
    calls.push({ url: u, method, body: init?.body as string | undefined });
    if (u.endsWith("/data-policy/deletion-request")) {
      return Promise.resolve(
        jsonOk(
          {
            request_id: "req-1",
            runner_id: "01RUNNER",
            requested_at: "2026-11-03T00:00:00.000Z",
            status: "requested",
            stores: [
              { store: "runner_local", status: "unconfirmed" },
              { store: "central_d1", status: "requested" },
              { store: "central_r2", status: "requested" },
            ],
            physical_erasure_guaranteed: false,
            note: ERASURE_NOTE,
          },
          201,
        ),
      );
    }
    if (u.endsWith("/data-policy") && method === "PUT") {
      const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      policy = policyFixture({
        ...body,
        effective: {
          allow_local_execution: true,
          allow_central_upload: true,
          allow_diagnostics: true,
          allow_backup: true,
          deletion: { status: "available", physical_erasure_guaranteed: false },
          reasons: [],
        },
      });
      return Promise.resolve(jsonOk(policy));
    }
    if (u.endsWith("/data-policy")) {
      return Promise.resolve(jsonOk(policy));
    }
    return Promise.resolve(jsonOk({ runners: list }));
  });
  return { client: new RunnersApiClient({ baseUrl: BASE, fetchImpl }), calls };
}

async function openPanel() {
  const toggle = buttons().find((b) => b.textContent === "Data & logs");
  expect(toggle).toBeTruthy();
  await act(async () => {
    toggle!.click();
  });
  await act(async () => {
    await new Promise((r) => setTimeout(r, 5));
  });
}

describe("RunnersList data & logs opt-in (VITE_RUNNER_DATA_OPTIN)", () => {
  afterEach(() => {
    setDataOptInFlag(false);
    vi.restoreAllMocks();
  });

  it("flag OFF (default) renders no data settings and calls no data-policy endpoint", async () => {
    const { client, calls } = dataPolicyClient();
    await render(client);
    expect(text()).toContain("OCI A1");
    expect(text()).not.toContain("Data & logs");
    expect(buttons().some((b) => /data/i.test(b.textContent ?? ""))).toBe(false);
    expect(calls.some((c) => c.url.includes("/data-policy"))).toBe(false);
  });

  it("flag ON offers the settings per active runner only", async () => {
    setDataOptInFlag(true);
    const { client } = dataPolicyClient([
      runner(),
      runner({
        id: "01REV",
        display_name: "Ghost",
        status: "revoked",
        online: false,
      }),
    ]);
    await render(client);
    expect(text()).toContain("OCI A1");
    // One toggle for the active Runner; the revoked one has no data surface.
    expect(buttons().filter((b) => b.textContent === "Data & logs")).toHaveLength(1);
  });

  it("flag ON loads the policy and shows what the server allows", async () => {
    setDataOptInFlag(true);
    const { client, calls } = dataPolicyClient();
    await render(client);
    await openPanel();
    expect(
      calls.some(
        (c) =>
          c.method === "GET" &&
          c.url.endsWith("/v1/runners/01RUNNER/data-policy"),
      ),
    ).toBe(true);
    expect(text()).toContain("Upload this Runner's run data to Ato");
    expect(text()).toContain("Include logs and error messages");
    expect(text()).toContain("Retention (days)");
    expect(text()).toContain("Local only (no central copy)");
    // The effective decision comes from the server, not from the checkboxes.
    expect(text()).toContain(
      "Central upload: Not allowed · diagnostics: Not allowed · backup: Not allowed",
    );
  });

  it("flag ON saves the opt-in, log opt-in, retention, destination and key reference", async () => {
    setDataOptInFlag(true);
    const { client, calls } = dataPolicyClient();
    await render(client);
    await openPanel();

    const checkboxes = Array.from(
      container.querySelectorAll<HTMLInputElement>('input[type="checkbox"]'),
    );
    expect(checkboxes).toHaveLength(2);
    await act(async () => {
      checkboxes[0].click();
      checkboxes[1].click();
    });
    const retention = container.querySelector<HTMLInputElement>('input[type="number"]')!;
    const keyReference = container.querySelector<HTMLInputElement>("input[placeholder]")!;
    const select = container.querySelector<HTMLSelectElement>("select")!;
    await act(async () => {
      const setValue = Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value",
      )!.set!;
      setValue.call(retention, "30");
      retention.dispatchEvent(new Event("input", { bubbles: true }));
      setValue.call(keyReference, "kms://ato/stg/runner-backup");
      keyReference.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => {
      const setSelect = Object.getOwnPropertyDescriptor(
        HTMLSelectElement.prototype,
        "value",
      )!.set!;
      setSelect.call(select, "r2");
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await act(async () => {
      buttons().find((b) => b.textContent === "Save data settings")!.click();
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 5));
    });

    const put = calls.find((c) => c.method === "PUT");
    expect(put?.url).toBe(BASE + "/v1/runners/01RUNNER/data-policy");
    expect(JSON.parse(put!.body!)).toEqual({
      opt_in: true,
      log_opt_in: true,
      retention_days: 30,
      storage_backend: "r2",
      encryption_key_ref: "kms://ato/stg/runner-backup",
    });
    expect(text()).toContain(
      "Central upload: Allowed · diagnostics: Allowed · backup: Allowed",
    );
  });

  it("flag ON requests deletion and states that physical erasure is not guaranteed", async () => {
    setDataOptInFlag(true);
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
    const { client, calls } = dataPolicyClient();
    await render(client);
    await openPanel();

    await act(async () => {
      buttons().find((b) => b.textContent === "Request data deletion")!.click();
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 5));
    });

    expect(confirm).toHaveBeenCalled();
    expect(
      calls.some(
        (c) => c.method === "POST" && c.url.endsWith("/data-policy/deletion-request"),
      ),
    ).toBe(true);
    // Per-store status is reported honestly...
    expect(text()).toContain("Deletion requested for 3 stores.");
    expect(text()).toContain("runner_local: unconfirmed");
    expect(text()).toContain("central_r2: requested");
    // ...and the API's own limit statement is shown, not a promise.
    expect(text()).toContain(ERASURE_NOTE);
    expect(text().toLowerCase()).not.toContain("deleted");
  });
});
