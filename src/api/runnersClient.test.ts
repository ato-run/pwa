import { describe, it, expect, vi } from "vitest";
import {
  RunnersApiClient,
  RunnersAuthError,
  RunnersApiError,
  RunnersConnectionError,
} from "./runnersClient";

const BASE = "https://api.test.run";

function makeOkFetch(body: unknown, status = 200): typeof fetch {
  return vi.fn().mockResolvedValue({
    ok: status >= 200 && status < 300,
    status,
    json: () => Promise.resolve(body),
  } as Response);
}

function lastCall(mockFetch: typeof fetch): [string, RequestInit] {
  const calls = (mockFetch as ReturnType<typeof vi.fn>).mock.calls;
  return calls[calls.length - 1] as [string, RequestInit];
}

const RUNNER = {
  id: "01ABC",
  display_name: "OCI A1",
  kind: "connected_runner" as const,
  os: "linux",
  arch: "aarch64",
  capabilities: ["linux", "aarch64"],
  public_base_url: null,
  status: "active" as const,
  online: true,
  last_seen_at: "2026-06-10T00:00:00.000Z",
  created_at: "2026-06-09 12:00:00",
};

describe("RunnersApiClient", () => {
  it("list_runners_uses_cookie_session", async () => {
    const mockFetch = makeOkFetch({ runners: [RUNNER] });
    const client = new RunnersApiClient({ baseUrl: BASE, fetchImpl: mockFetch });

    const runners = await client.listRunners();

    const [url, init] = lastCall(mockFetch);
    expect(url).toBe(`${BASE}/v1/runners`);
    expect(init.method).toBe("GET");
    expect(init.credentials).toBe("include");
    expect(runners).toHaveLength(1);
    expect(runners[0].online).toBe(true);
  });

  it("does not expose managed service devices as personal runners", async () => {
    const client = new RunnersApiClient({ baseUrl: BASE, fetchImpl: makeOkFetch({
      runners: [
        { ...RUNNER, id: "managed", management_kind: "ato_managed" },
        { ...RUNNER, id: "personal", management_kind: "user_managed" },
      ],
    }) });
    expect((await client.listRunners()).map(runner => runner.id)).toEqual(["personal"]);
  });

  it("list_runners_tolerates_missing_array", async () => {
    const client = new RunnersApiClient({
      baseUrl: BASE,
      fetchImpl: makeOkFetch({}),
    });
    expect(await client.listRunners()).toEqual([]);
  });

  it("revoke_posts_to_encoded_id", async () => {
    const mockFetch = makeOkFetch({
      ok: true,
      runner: { ...RUNNER, status: "revoked", online: false },
    });
    const client = new RunnersApiClient({ baseUrl: BASE, fetchImpl: mockFetch });

    const runner = await client.revokeRunner("01ABC/odd id");

    const [url, init] = lastCall(mockFetch);
    expect(url).toBe(`${BASE}/v1/runners/01ABC%2Fodd%20id/revoke`);
    expect(init.method).toBe("POST");
    expect(init.credentials).toBe("include");
    expect(runner?.status).toBe("revoked");
  });

  it("archive_posts_to_encoded_id", async () => {
    const mockFetch = makeOkFetch({
      ok: true,
      runner: { ...RUNNER, status: "revoked", archived_at: "2026-06-11T00:00:00Z" },
    });
    const client = new RunnersApiClient({ baseUrl: BASE, fetchImpl: mockFetch });

    const runner = await client.archiveRunner("01ABC/odd id");

    const [url, init] = lastCall(mockFetch);
    expect(url).toBe(`${BASE}/v1/runners/01ABC%2Fodd%20id/archive`);
    expect(init.method).toBe("POST");
    expect(init.credentials).toBe("include");
    expect(runner?.archived_at).toBe("2026-06-11T00:00:00Z");
    expect(runner?.status).toBe("revoked"); // archive never un-revokes
  });

  it("401_throws_runners_auth_error", async () => {
    const client = new RunnersApiClient({
      baseUrl: BASE,
      fetchImpl: makeOkFetch({ error: "auth_required" }, 401),
    });
    await expect(client.listRunners()).rejects.toBeInstanceOf(
      RunnersAuthError,
    );
  });

  it("api_error_carries_code_and_message", async () => {
    const client = new RunnersApiClient({
      baseUrl: BASE,
      fetchImpl: makeOkFetch(
        { error: "not_found", message: "Runner not found" },
        404,
      ),
    });
    const err = await client.revokeRunner("missing").catch((e) => e);
    expect(err).toBeInstanceOf(RunnersApiError);
    expect((err as RunnersApiError).code).toBe("not_found");
    expect((err as RunnersApiError).status).toBe(404);
  });

  it("network_failure_throws_connection_error", async () => {
    const client = new RunnersApiClient({
      baseUrl: BASE,
      fetchImpl: vi.fn().mockRejectedValue(new Error("offline")),
    });
    await expect(client.listRunners()).rejects.toBeInstanceOf(
      RunnersConnectionError,
    );
  });

  // ── Owner Runner usage controls (ato-api ISSUE-07) ──────────────────────────
  it("get_runner_usage_reads_the_owner_projection", async () => {
    const mockFetch = makeOkFetch({
      drained_at: null,
      active_leases: 2,
      surface: "remote",
      management_kind: "user_managed",
    });
    const client = new RunnersApiClient({ baseUrl: BASE, fetchImpl: mockFetch });

    const usage = await client.getRunnerUsage("01ABC/odd id");

    const [url, init] = lastCall(mockFetch);
    expect(url).toBe(`${BASE}/v1/runners/01ABC%2Fodd%20id/usage`);
    expect(init.method).toBe("GET");
    expect(init.credentials).toBe("include");
    expect(usage).toEqual({
      drained_at: null,
      active_leases: 2,
      surface: "remote",
      management_kind: "user_managed",
    });
  });

  it("drain_and_undrain_post_to_the_usage_routes", async () => {
    const mockFetch = makeOkFetch({
      drained_at: "2026-11-03T00:00:00.000Z",
      active_leases: 0,
      surface: "local",
      management_kind: "user_managed",
    });
    const client = new RunnersApiClient({ baseUrl: BASE, fetchImpl: mockFetch });

    await client.drainRunner("01ABC");
    let [url, init] = lastCall(mockFetch);
    expect(url).toBe(`${BASE}/v1/runners/01ABC/usage/drain`);
    expect(init.method).toBe("POST");
    expect(init.credentials).toBe("include");

    await client.undrainRunner("01ABC");
    [url, init] = lastCall(mockFetch);
    expect(url).toBe(`${BASE}/v1/runners/01ABC/usage/undrain`);
    expect(init.method).toBe("POST");
  });

  it("stop_usage_returns_the_requested_lease_ids", async () => {
    const mockFetch = makeOkFetch({
      ok: true,
      stop_requested: 2,
      lease_ids: ["l1", "l2"],
      not_stoppable: 0,
    });
    const client = new RunnersApiClient({ baseUrl: BASE, fetchImpl: mockFetch });

    const result = await client.stopRunnerUsage("01ABC");

    const [url, init] = lastCall(mockFetch);
    expect(url).toBe(`${BASE}/v1/runners/01ABC/usage/stop`);
    expect(init.method).toBe("POST");
    expect(result).toEqual({
      stop_requested: 2,
      lease_ids: ["l1", "l2"],
      not_stoppable: 0,
    });
  });

  it("stop_usage_tolerates_a_sparse_body", async () => {
    const client = new RunnersApiClient({ baseUrl: BASE, fetchImpl: makeOkFetch({}) });
    expect(await client.stopRunnerUsage("01ABC")).toEqual({
      stop_requested: 0,
      lease_ids: [],
      not_stoppable: 0,
    });
  });

  // ── The runs on one Runner (GET /v1/runners/:id/runs) ─────────────────────
  it("get_runner_runs_reads_own_and_other_accounts_runs", async () => {
    const mockFetch = makeOkFetch({
      runs: [
        {
          run_id: "run_1",
          instance_id: "cinst_1",
          display_name: "Ato Mail",
          state: "running",
          started_at: "2026-11-20T00:00:00.000Z",
          runtime_policy: "always_on",
          own: true,
        },
        {
          run_id: "run_2",
          instance_id: null,
          display_name: "somebody else's app",
          state: "starting",
          started_at: null,
          runtime_policy: null,
          own: false,
        },
      ],
    });
    const client = new RunnersApiClient({ baseUrl: BASE, fetchImpl: mockFetch });

    const runs = await client.getRunnerRuns("01ABC/odd id");

    const [url, init] = lastCall(mockFetch);
    expect(url).toBe(`${BASE}/v1/runners/01ABC%2Fodd%20id/runs`);
    expect(init.method).toBe("GET");
    expect(init.credentials).toBe("include");
    expect(runs).toHaveLength(2);
    expect(runs[0]).toMatchObject({
      run_id: "run_1",
      state: "running",
      runtime_policy: "always_on",
      own: true,
    });
    expect(runs[1].own).toBe(false);
  });

  it("get_runner_runs_tolerates_a_missing_array", async () => {
    const client = new RunnersApiClient({
      baseUrl: BASE,
      fetchImpl: makeOkFetch({}),
    });
    expect(await client.getRunnerRuns("01ABC")).toEqual([]);
  });

  it("runs_404_is_a_plain_api_error_for_an_older_api", async () => {
    const client = new RunnersApiClient({
      baseUrl: BASE,
      fetchImpl: makeOkFetch(
        { error: "not_found", message: "Endpoint not found" },
        404,
      ),
    });
    const err = await client.getRunnerRuns("01ABC").catch((e) => e);
    expect(err).toBeInstanceOf(RunnersApiError);
    expect((err as RunnersApiError).status).toBe(404);
  });

  it("usage_404_is_a_plain_api_error_when_the_server_flag_is_off", async () => {
    const client = new RunnersApiClient({
      baseUrl: BASE,
      fetchImpl: makeOkFetch(
        { error: "not_found", message: "Endpoint not found" },
        404,
      ),
    });
    const err = await client.getRunnerUsage("01ABC").catch((e) => e);
    expect(err).toBeInstanceOf(RunnersApiError);
    expect((err as RunnersApiError).status).toBe(404);
  });
});

describe("RunnersApiClient data policy (ISSUE-08)", () => {
  const POLICY = {
    runner_id: "01ABC",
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
  };

  it("get_uses_the_encoded_runner_id_and_the_cookie_session", async () => {
    const mockFetch = makeOkFetch(POLICY);
    const client = new RunnersApiClient({ baseUrl: BASE, fetchImpl: mockFetch });

    const policy = await client.getRunnerDataPolicy("01ABC/odd id");

    const [url, init] = lastCall(mockFetch);
    expect(url).toBe(BASE + "/v1/runners/01ABC%2Fodd%20id/data-policy");
    expect(init.method).toBe("GET");
    expect(init.credentials).toBe("include");
    expect(policy.effective.allow_local_execution).toBe(true);
  });

  it("put_sends_a_full_replacement", async () => {
    const mockFetch = makeOkFetch({ ...POLICY, opt_in: true });
    const client = new RunnersApiClient({ baseUrl: BASE, fetchImpl: mockFetch });

    await client.putRunnerDataPolicy("01ABC", {
      opt_in: true,
      log_opt_in: false,
      retention_days: 30,
      storage_backend: "r2",
      encryption_key_ref: "kms://ato/stg/x",
    });

    const [url, init] = lastCall(mockFetch);
    expect(url).toBe(BASE + "/v1/runners/01ABC/data-policy");
    expect(init.method).toBe("PUT");
    expect(JSON.parse(String(init.body))).toEqual({
      opt_in: true,
      log_opt_in: false,
      retention_days: 30,
      storage_backend: "r2",
      encryption_key_ref: "kms://ato/stg/x",
    });
  });

  it("deletion_request_posts_and_carries_the_no-guarantee_note", async () => {
    const note =
      "A deletion request is recorded for each store, but physical erasure is not guaranteed.";
    const mockFetch = makeOkFetch(
      {
        request_id: "req-1",
        runner_id: "01ABC",
        requested_at: "2026-11-03T00:00:00.000Z",
        status: "requested",
        stores: [{ store: "runner_local", status: "unconfirmed" }],
        physical_erasure_guaranteed: false,
        note,
      },
      201,
    );
    const client = new RunnersApiClient({ baseUrl: BASE, fetchImpl: mockFetch });

    const receipt = await client.requestRunnerDataDeletion("01ABC");

    const [url, init] = lastCall(mockFetch);
    expect(url).toBe(BASE + "/v1/runners/01ABC/data-policy/deletion-request");
    expect(init.method).toBe("POST");
    expect(receipt.physical_erasure_guaranteed).toBe(false);
    expect(receipt.note).toBe(note);
  });

  it("a flag-off api surfaces a not_found api error", async () => {
    const client = new RunnersApiClient({
      baseUrl: BASE,
      fetchImpl: makeOkFetch(
        { error: "not_found", message: "Endpoint not found" },
        404,
      ),
    });
    const err = await client.getRunnerDataPolicy("01ABC").catch((e) => e);
    expect(err).toBeInstanceOf(RunnersApiError);
    expect((err as RunnersApiError).code).toBe("not_found");
    expect((err as RunnersApiError).status).toBe(404);
  });
});
