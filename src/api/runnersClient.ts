/**
 * Client for the Connected Runner registry on the public Ato API
 * (`/v1/runners`, ato-api PR #17).
 *
 * Security & boundary notes (same contract as RunsApiClient):
 *   - Auth is the account *cookie session* (`credentials: "include"`). It
 *     never sends a Runtime bearer token and never touches the
 *     DesktopRuntime control plane (`/v1/runtime/*`).
 *   - The PWA only ever sees registered devices and revokes them. Runner
 *     tokens are returned once at registration (done by the runner CLI,
 *     not the PWA) and are never readable here.
 *   - `online` is computed server-side from last_seen_at; the PWA renders
 *     it as-is and never invents liveness.
 */

import { accountApiBase, fetchWithConnectionAuth } from "../app/connection";

function defaultBaseUrl(): string {
  return accountApiBase();
}

export type RunnerKind =
  "desktop_companion" | "connected_runner" | "hosted_runner";

/**
 * A short-lived attach-enrollment code (`POST /v1/runners/attach-enrollments`).
 *
 * The API returns the token exactly once. The PWA displays it once and must
 * never persist it or write it to a log; the server stores only its hash.
 */
export interface AttachEnrollment {
  enrollment_id: string;
  /** Single-use enrollment credential. Shown once; never store or log it. */
  enrollment_token: string;
  /** ISO timestamp: the code is valid for ten minutes from issue. */
  expires_at: string;
}

export interface RunnerDevice {
  id: string;
  display_name: string;
  kind: RunnerKind;
  /** Server-owned boundary; kind describes implementation only. */
  management_kind?: "ato_managed" | "user_managed";
  management_pool_id?: string | null;
  os: string | null;
  arch: string | null;
  capabilities: string[];
  supported_lease_kinds?: string[];
  public_base_url: string | null;
  status: "active" | "revoked";
  online: boolean;
  last_seen_at: string | null;
  created_at: string;
  /** The `ato` version the runner last reported (null until it reports one). */
  agent_version?: string | null;
  /** A self-update to this exact target is pending (set by Update; clears once
   *  the runner reports it reached the target). */
  update_requested_version?: string | null;
  /** The runner is older than the operator's configured target → "Update" is
   *  offered. False when no target is set or the runner is up to date. */
  update_available?: boolean;
  /** UI-only archive (hide) state; null unless archived. Distinct from
   *  `status: "revoked"`. The default list omits archived devices. */
  archived_at?: string | null;
}

/**
 * Owner-facing usage of ONE of this account's runners
 * (`GET /v1/runners/:id/usage`, ato-api ISSUE-07).
 *
 * This is deliberately a closed four-field projection: the API never sends a
 * runner token, a public base URL or an address through it, and the PWA must
 * not expect one.
 */
export interface RunnerUsage {
  /** Set while the runner takes no NEW leases; existing leases keep running. */
  drained_at: string | null;
  /** How many of THIS account's leases are active on the runner right now. */
  active_leases: number;
  /** Coarse reachability class derived server-side from public_base_url. */
  surface: "local" | "remote" | "unknown";
  management_kind?: "ato_managed" | "user_managed";
}

/**
 * One Run currently on a Runner (`GET /v1/runners/:id/runs`).
 *
 * `own` distinguishes this account's runs from other accounts' runs on the
 * same device. A run with `own: false` is anonymised on screen: the API names
 * it but the viewer may not act on it.
 */
export interface RunnerRun {
  run_id: string;
  /** The Instance this run belongs to, when the API can name one. */
  instance_id: string | null;
  display_name: string | null;
  state: "starting" | "running" | "stopping";
  started_at: string | null;
  /** The Instance's mutable policy; null when it has none (for example a
   *  one-off run). Never a promise that the app restarts. */
  runtime_policy: "always_on" | "on_demand" | null;
  own: boolean;
}

/** Result of `POST /v1/runners/:id/usage/stop`: a stop REQUEST per lease.
 *  The runner still tears the workload down and acks, so this is not proof the
 *  process is gone. */
export interface RunnerUsageStopResult {
  stop_requested: number;
  lease_ids: string[];
  /** Leases the generic stop refuses (Activity-fenced runs). Reported, never
   *  counted as stopped. */
  not_stoppable: number;
}

/** Where a central copy of a Runner's data may live. `local` means "no
 *  central copy", and cannot authorize an upload however the opt-in is set. */
export type RunnerDataStorageBackend = "local" | "d1" | "r2" | "d1_r2";

export const RUNNER_DATA_STORAGE_BACKENDS: readonly RunnerDataStorageBackend[] = [
  "local",
  "d1",
  "r2",
  "d1_r2",
];

/** The server's decision for a policy. Every central flag is false unless the
 *  owner opted in AND the retention/destination rules are satisfied. */
export interface RunnerDataPolicyEffective {
  allow_local_execution: boolean;
  allow_central_upload: boolean;
  allow_diagnostics: boolean;
  allow_backup: boolean;
  deletion: {
    status: "not_required" | "available";
    physical_erasure_guaranteed: false;
  };
  /** Denial codes only; the server never echoes a submitted value. */
  reasons: string[];
}

export interface RunnerDataPolicy {
  runner_id: string;
  opt_in: boolean;
  log_opt_in: boolean;
  retention_days: number | null;
  storage_backend: RunnerDataStorageBackend | string;
  /** A reference ("kms://…", "env:NAME"), never key material. */
  encryption_key_ref: string | null;
  updated_at: string | null;
  effective: RunnerDataPolicyEffective;
}

export interface RunnerDataPolicyUpdate {
  opt_in: boolean;
  log_opt_in: boolean;
  retention_days: number | null;
  storage_backend: RunnerDataStorageBackend;
  encryption_key_ref: string | null;
}

export interface RunnerDataDeletionReceipt {
  request_id: string;
  runner_id: string;
  requested_at: string;
  status: string;
  stores: Array<{
    store: string;
    status: "requested" | "unconfirmed";
  }>;
  /** Always false: a request is recorded, physical erasure is not proven. */
  physical_erasure_guaranteed: boolean;
  /** The server's statement of that limit, shown verbatim. */
  note: string;
}

export class RunnersAuthError extends Error {
  readonly status = 401;
  constructor() {
    super("Runners API: not signed in (401). Sign in to your Ato account.");
    this.name = "RunnersAuthError";
  }
}

export class RunnersConnectionError extends Error {
  constructor(cause?: unknown) {
    super(
      `Runners API: could not connect. ${cause instanceof Error ? cause.message : String(cause)}`,
    );
    this.name = "RunnersConnectionError";
  }
}

export class RunnersApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "RunnersApiError";
  }
}

export class RunnersApiClient {
  private readonly baseUrl: string;
  private readonly fetchImpl: typeof fetch;

  constructor(config: { baseUrl?: string; fetchImpl?: typeof fetch } = {}) {
    this.baseUrl = (config.baseUrl ?? defaultBaseUrl()).replace(/\/$/, "");
    this.fetchImpl = config.fetchImpl ?? fetch.bind(globalThis);
  }

  private async request<T>(
    path: string,
    method: "GET" | "POST" | "PUT",
    body?: unknown,
  ): Promise<T> {
    let res: Response;
    try {
      res = await fetchWithConnectionAuth(
        `${this.baseUrl}${path}`,
        {
          method,
          headers:
            body === undefined ? {} : { "Content-Type": "application/json" },
          body: body === undefined ? undefined : JSON.stringify(body),
        }, this.fetchImpl);
    } catch (err) {
      throw new RunnersConnectionError(err);
    }

    if (res.status === 401) throw new RunnersAuthError();

    let json: unknown;
    try {
      json = await res.json();
    } catch (err) {
      throw new RunnersConnectionError(err);
    }

    if (!res.ok) {
      const j = json as Record<string, string> | undefined;
      const code = j?.["error"] ?? "runners_api_error";
      const message = j?.["message"] ?? `HTTP ${res.status}`;
      throw new RunnersApiError(res.status, code, message);
    }

    return json as T;
  }

  /** GET /v1/runners — list this account's runner devices. */
  async listRunners(): Promise<RunnerDevice[]> {
    const raw = await this.request<{ runners?: RunnerDevice[] }>(
      "/v1/runners",
      "GET",
    );
    return Array.isArray(raw.runners)
      ? raw.runners.filter((runner) => runner.management_kind !== "ato_managed")
      : [];
  }

  /**
   * POST /v1/runners/attach-enrollments — mint a ten-minute, single-use code
   * that attaches one user-owned Runner to this account. The response carries
   * the only copy of the token, so the caller shows it once and never stores
   * or logs it.
   */
  async createAttachEnrollment(): Promise<AttachEnrollment> {
    return this.request<AttachEnrollment>(
      "/v1/runners/attach-enrollments",
      "POST",
      {},
    );
  }

  /**
   * POST /v1/runners/attach-enrollments/:id/revoke — invalidate an unspent
   * code. Owner-scoped; only the issued code is revoked, never a device.
   */
  async revokeAttachEnrollment(id: string): Promise<void> {
    await this.request<{ ok?: boolean }>(
      `/v1/runners/attach-enrollments/${encodeURIComponent(id)}/revoke`,
      "POST",
      {},
    );
  }

  /** POST /v1/runners/:id/revoke — revoke a device (idempotent). */
  async revokeRunner(id: string): Promise<RunnerDevice | null> {
    const raw = await this.request<{ runner?: RunnerDevice }>(
      `/v1/runners/${encodeURIComponent(id)}/revoke`,
      "POST",
      {},
    );
    return raw.runner ?? null;
  }

  /**
   * POST /v1/runners/:id/archive — hide a (revoked) device. UI state only; the
   * API rejects archiving a non-revoked runner. Idempotent.
   */
  async archiveRunner(id: string): Promise<RunnerDevice | null> {
    const raw = await this.request<{ runner?: RunnerDevice }>(
      `/v1/runners/${encodeURIComponent(id)}/archive`,
      "POST",
      {},
    );
    return raw.runner ?? null;
  }

  /**
   * GET /v1/runners/:id/usage — the owner's own runner usage. Gated by the
   * server flag RUNNER_OWNER_CONTROLS_ENABLED; when it is off the API answers
   * the app-wide 404, which surfaces here as a RunnersApiError(404).
   */
  async getRunnerUsage(id: string): Promise<RunnerUsage> {
    return this.request<RunnerUsage>(
      `/v1/runners/${encodeURIComponent(id)}/usage`,
      "GET",
    );
  }

  /**
   * GET /v1/runners/:id/runs — the runs currently on one Runner: this
   * account's own runs and, with `own: false`, the fact that other accounts
   * have runs there. Gated like `/usage`; an API that predates the route
   * answers 404 (a `RunnersApiError`), which the screen renders as a count
   * from `/usage` instead of an error.
   */
  async getRunnerRuns(id: string): Promise<RunnerRun[]> {
    const raw = await this.request<{ runs?: RunnerRun[] }>(
      `/v1/runners/${encodeURIComponent(id)}/runs`,
      "GET",
    );
    return Array.isArray(raw.runs) ? raw.runs : [];
  }

  /**
   * POST /v1/runners/:id/usage/drain — stop NEW assignments to this runner.
   * Work already running on it keeps running (the API never stops in-flight
   * leases on drain). Idempotent.
   */
  async drainRunner(id: string): Promise<RunnerUsage> {
    return this.request<RunnerUsage>(
      `/v1/runners/${encodeURIComponent(id)}/usage/drain`,
      "POST",
      {},
    );
  }

  /** POST /v1/runners/:id/usage/undrain — clear the drain. Idempotent. */
  async undrainRunner(id: string): Promise<RunnerUsage> {
    return this.request<RunnerUsage>(
      `/v1/runners/${encodeURIComponent(id)}/usage/undrain`,
      "POST",
      {},
    );
  }

  /**
   * POST /v1/runners/:id/usage/stop — request a stop for this account's active
   * leases on the runner. The runner performs the teardown; this only records
   * the request, the same way the owner Run stop does.
   */
  async stopRunnerUsage(id: string): Promise<RunnerUsageStopResult> {
    const raw = await this.request<{
      stop_requested?: number;
      lease_ids?: string[];
      not_stoppable?: number;
    }>(`/v1/runners/${encodeURIComponent(id)}/usage/stop`, "POST", {});
    return {
      stop_requested: raw.stop_requested ?? 0,
      lease_ids: Array.isArray(raw.lease_ids) ? raw.lease_ids : [],
      not_stoppable: raw.not_stoppable ?? 0,
    };
  }

  /**
   * POST /v1/runners/:id/update — request a self-update for this runner. The
   * server uses its configured MINIMUM (RUNNER_MIN_AGENT_VERSION); the runner
   * picks the directive up on its next heartbeat and self-updates to the latest
   * release (which must satisfy the minimum) when idle. Returns the minimum the
   * request was recorded against.
   */
  async requestRunnerUpdate(id: string): Promise<string> {
    const raw = await this.request<{ minimum_version?: string }>(
      `/v1/runners/${encodeURIComponent(id)}/update`,
      "POST",
      {},
    );
    return raw.minimum_version ?? "";
  }

  /**
   * GET /v1/runners/:id/data-policy — the owner's data/log opt-in for one
   * Runner, plus the server's effective decision. Only exists while the API's
   * RUNNER_DATA_OPTIN_ENABLED is on; otherwise the route is a plain 404 and the
   * PWA never renders this UI (VITE_RUNNER_DATA_OPTIN gates rendering).
   */
  async getRunnerDataPolicy(id: string): Promise<RunnerDataPolicy> {
    return this.request<RunnerDataPolicy>(
      `/v1/runners/${encodeURIComponent(id)}/data-policy`,
      "GET",
    );
  }

  /** PUT /v1/runners/:id/data-policy — full replacement of the policy. */
  async putRunnerDataPolicy(
    id: string,
    input: RunnerDataPolicyUpdate,
  ): Promise<RunnerDataPolicy> {
    return this.request<RunnerDataPolicy>(
      `/v1/runners/${encodeURIComponent(id)}/data-policy`,
      "PUT",
      input,
    );
  }

  /**
   * POST /v1/runners/:id/data-policy/deletion-request — records a deletion
   * request. The response states, in-band, that physical erasure is NOT
   * guaranteed; the UI shows that verbatim instead of promising deletion.
   */
  async requestRunnerDataDeletion(id: string): Promise<RunnerDataDeletionReceipt> {
    return this.request<RunnerDataDeletionReceipt>(
      `/v1/runners/${encodeURIComponent(id)}/data-policy/deletion-request`,
      "POST",
      {},
    );
  }
}
