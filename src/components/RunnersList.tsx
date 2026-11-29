import { t, useLocale } from "@/i18n/locale";
import { Message } from "@/i18n/Message";
import { Fragment, useCallback, useEffect, useRef, useState } from "react";

import {
  RunnersApiClient,
  RunnersAuthError,
  type RunnerDevice,
  type RunnerUsage,
} from "../api/runnersClient";
import type { AccountAuthState } from "../auth/accountTypes";
import {
  isOwnerRunnerControlsEnabled,
  isRunnerDataOptInEnabled,
} from "../config/featureFlags";
import EmptyState from "./EmptyState";
import ConnectRunnerGuide from "./ConnectRunnerGuide";
import RunnerDataPolicyPanel from "./RunnerDataPolicyPanel";

interface RunnersListProps {
  client: RunnersApiClient;
  accountState: AccountAuthState;
  onAccountSignIn: () => void;
}

function describeLastSeen(iso: string | null): string {
  if (!iso) return "never";
  const seen = Date.parse(iso);
  if (Number.isNaN(seen)) return iso;
  const deltaSec = Math.max(0, Math.round((Date.now() - seen) / 1000));
  if (deltaSec < 60) return t("{{value0}}s ago", { value0: deltaSec });
  if (deltaSec < 3600) return t("{{value0}}m ago", { value0: Math.round(deltaSec / 60) });
  if (deltaSec < 86400) return t("{{value0}}h ago", { value0: Math.round(deltaSec / 3600) });
  return t("{{value0}}d ago", { value0: Math.round(deltaSec / 86400) });
}

/** Coarse reachability label the API derives from public_base_url. */
function surfaceLabel(surface: RunnerUsage["surface"]): string {
  switch (surface) {
    case "local":
      return t("Local");
    case "remote":
      return t("Remote");
    default:
      return t("Unknown");
  }
}

function kindLabel(kind: RunnerDevice["kind"]): string {
  switch (kind) {
    case "desktop_companion":
      return t("Desktop Companion");
    case "hosted_runner":
      return t("Hosted Runner");
    default:
      return t("Connected Runner");
  }
}

/**
 * Connected Runners — the account's enrolled execution devices.
 *
 * Lists devices from GET /v1/runners (cookie-session auth on the public
 * API) with the server-derived online flag; the PWA never invents
 * liveness. Enrollment codes are minted here and spent by the device's
 * Connected Realization Worker.
 */
export default function RunnersList({
  client,
  accountState,
  onAccountSignIn,
}: RunnersListProps) {
  useLocale();
  const [runners, setRunners] = useState<RunnerDevice[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [needsSignIn, setNeedsSignIn] = useState(false);
  const [revoking, setRevoking] = useState<string | null>(null);
  const [archiving, setArchiving] = useState<string | null>(null);
  const [updating, setUpdating] = useState<string | null>(null);
  const [showRevoked, setShowRevoked] = useState(false);
  const [showConnectGuide, setShowConnectGuide] = useState(false);
  // Which Runner's data settings are expanded. The controls themselves are
  // gated on VITE_RUNNER_DATA_OPTIN (default OFF, matching the API's hidden
  // 404), so this never opens a surface the server would refuse.
  const [dataPolicyFor, setDataPolicyFor] = useState<string | null>(null);
  // Owner usage controls are gated by VITE_OWNER_RUNNER_CONTROLS (default off).
  // When the API flag is off as well the usage reads 404, so a failed read
  // simply leaves that runner without controls (fail closed).
  const [usage, setUsage] = useState<Record<string, RunnerUsage>>({});
  const [usageBusy, setUsageBusy] = useState<string | null>(null);
  const alive = useRef(true);

  const loadUsage = useCallback(
    async (list: RunnerDevice[]) => {
      if (!isOwnerRunnerControlsEnabled()) return;
      const active = list.filter((runner) => runner.status === "active");
      const entries = await Promise.all(
        active.map(async (runner) => {
          try {
            return [runner.id, await client.getRunnerUsage(runner.id)] as const;
          } catch {
            // A runner whose usage cannot be read gets no controls: never guess
            // a drained/active state.
            return null;
          }
        }),
      );
      if (!alive.current) return;
      const next: Record<string, RunnerUsage> = {};
      for (const entry of entries) {
        if (entry) next[entry[0]] = entry[1];
      }
      setUsage(next);
    },
    [client],
  );

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const list = await client.listRunners();
      if (!alive.current) return;
      setNeedsSignIn(false);
      setRunners(list.filter((runner) => runner.management_kind !== "ato_managed"));
      await loadUsage(list);
    } catch (err) {
      if (!alive.current) return;
      if (err instanceof RunnersAuthError) {
        setNeedsSignIn(true);
        setRunners(null);
      } else {
        setError(err instanceof Error ? err.message : String(err));
      }
    } finally {
      if (alive.current) setLoading(false);
    }
  }, [client, loadUsage]);

  useEffect(() => {
    alive.current = true;
    void load();
    return () => {
      alive.current = false;
    };
  }, [load]);

  const handleRevoke = useCallback(
    async (runner: RunnerDevice) => {
      const confirmed = window.confirm(
        t("Revoke \"{{value0}}\"? Its token stops working immediately; the device must be enrolled again to reconnect.", { value0: runner.display_name }),
      );
      if (!confirmed) return;
      setRevoking(runner.id);
      setError(null);
      try {
        await client.revokeRunner(runner.id);
        await load();
      } catch (err) {
        if (alive.current) {
          setError(err instanceof Error ? err.message : String(err));
        }
      } finally {
        if (alive.current) setRevoking(null);
      }
    },
    [client, load],
  );

  // Archive (hide) a revoked device. UI tidy-up only — the API rejects archiving
  // a non-revoked runner, and archiving never reactivates a token.
  const handleArchive = useCallback(
    async (runner: RunnerDevice) => {
      setArchiving(runner.id);
      setError(null);
      try {
        await client.archiveRunner(runner.id);
        await load();
      } catch (err) {
        if (alive.current) {
          setError(err instanceof Error ? err.message : String(err));
        }
      } finally {
        if (alive.current) setArchiving(null);
      }
    },
    [client, load],
  );

  // Request a self-update for one runner. The API records the directive; the
  // runner picks it up on its next heartbeat and self-updates when idle.
  const handleUpdate = useCallback(
    async (runner: RunnerDevice) => {
      setUpdating(runner.id);
      setError(null);
      try {
        await client.requestRunnerUpdate(runner.id);
        await load();
      } catch (err) {
        if (alive.current) {
          setError(err instanceof Error ? err.message : String(err));
        }
      } finally {
        if (alive.current) setUpdating(null);
      }
    },
    [client, load],
  );

  // Drain/undrain this runner's NEW assignments. Running work keeps running —
  // the server-side drain has exactly that meaning, and the UI must not imply
  // it stops anything.
  const handleDrain = useCallback(
    async (runner: RunnerDevice, undrain: boolean) => {
      setUsageBusy(runner.id);
      setError(null);
      try {
        const next = undrain
          ? await client.undrainRunner(runner.id)
          : await client.drainRunner(runner.id);
        if (alive.current) {
          setUsage((prev) => ({ ...prev, [runner.id]: next }));
        }
      } catch (err) {
        if (alive.current) {
          setError(err instanceof Error ? err.message : String(err));
        }
      } finally {
        if (alive.current) setUsageBusy(null);
      }
    },
    [client],
  );

  // Stop this account's runs on the runner. The API records a stop request per
  // lease; the runner tears the workload down and acks, so this reloads after
  // the request instead of claiming the processes are already gone.
  const handleStopUsage = useCallback(
    async (runner: RunnerDevice) => {
      const confirmed = window.confirm(
        t("Stop every run this account has on this runner? Their processes stop now."),
      );
      if (!confirmed) return;
      setUsageBusy(runner.id);
      setError(null);
      try {
        await client.stopRunnerUsage(runner.id);
        await load();
      } catch (err) {
        if (alive.current) {
          setError(err instanceof Error ? err.message : String(err));
        }
      } finally {
        if (alive.current) setUsageBusy(null);
      }
    },
    [client, load],
  );

  const accountLoading = accountState.status === "loading" && !needsSignIn;
  const signedOut =
    needsSignIn ||
    accountState.status === "signed_out" ||
    accountState.status === "error";

  const showOwnerControls = isOwnerRunnerControlsEnabled();
  const dataOptInEnabled = isRunnerDataOptInEnabled();
  const usageOf = (runner: RunnerDevice): RunnerUsage | undefined =>
    usage[runner.id];

  // The API already omits archived devices; split the rest for display. Active
  // runners show by default; revoked sit behind a "Show revoked" toggle.
  const list = runners ?? [];
  const active = list.filter((r) => r.status === "active");
  const revoked = list.filter((r) => r.status === "revoked");

  function renderRunner(runner: RunnerDevice) {
    return (
      <Fragment key={runner.id}>
      <div className="settings-action-row">
        <div>
          <div className="settings-action-title">
            <span
              className={
                runner.online
                  ? "status-dot status-dot--ready status-dot--leading"
                  : "status-dot status-dot--stopped status-dot--leading"
              }
              aria-hidden
            />
            {runner.display_name}
            {runner.status === "revoked" && t(" (revoked)")}
          </div>
          <div className="settings-action-desc">
            {kindLabel(runner.kind)}
            {runner.os ? ` · ${runner.os}` : ""}
            {runner.arch ? `/${runner.arch}` : ""}
            {" · "}
            {runner.online
              ? t("online")
              : t("offline — last seen {{value0}}", { value0: describeLastSeen(runner.last_seen_at) })}
          </div>
          {runner.capabilities.length > 0 && (
            <div className="settings-action-desc mono">
              {runner.capabilities.join(" · ")}
            </div>
          )}
          {runner.public_base_url && (
            <div className="settings-action-desc mono">{runner.public_base_url}</div>
          )}
          {showOwnerControls && usageOf(runner) && (
            <div className="settings-action-desc">
              <Message
                message={"Surface: {{value0}}{{value1}}{{value2}}"}
                values={{
                  value0: surfaceLabel(usageOf(runner)!.surface),
                  value1: usageOf(runner)!.drained_at
                    ? ` · ${t("Drained — no new runs are assigned here")}`
                    : "",
                  value2:
                    usageOf(runner)!.active_leases > 0
                      ? ` · ${t("{{value0}} running", { value0: usageOf(runner)!.active_leases })}`
                      : "",
                }}
              />
            </div>
          )}
          {runner.agent_version ? (
            <div className="settings-action-desc mono"><Message message={"ato v{{value0}}{{value1}}"} values={{ value0: runner.agent_version, value1: runner.update_requested_version
                ? t(" · update to latest requested (≥ v{{value0}})", { value0: runner.update_requested_version })
                : runner.update_available
                  ? t(" · update available")
                  : "" }} /></div>
          ) : (
            runner.status === "active" && (
              // A runner that has never reported a version predates self-update
              // and ignores the directive — say so instead of offering a button
              // that would never take effect.
              <div className="settings-action-desc mono"><Message message={"Legacy runner — update manually"} /></div>
            )
          )}
        </div>
        {runner.status === "active" ? (
          <div className="section-actions">
            {dataOptInEnabled && (
              <button
                className="settings-btn"
                onClick={() =>
                  setDataPolicyFor((current) =>
                    current === runner.id ? null : runner.id,
                  )
                }
                aria-expanded={dataPolicyFor === runner.id}
              >
                {dataPolicyFor === runner.id
                  ? t("Hide data settings")
                  : t("Data & logs")}
              </button>
            )}
            {runner.agent_version &&
              (runner.update_available || runner.update_requested_version) && (
                <button
                  className="settings-btn"
                  onClick={() => void handleUpdate(runner)}
                  disabled={updating === runner.id || !!runner.update_requested_version}
                  title={t("Update this runner to the latest ato release")}
                >
                  {updating === runner.id
                    ? t("Requesting…")
                    : runner.update_requested_version
                      ? t("Update requested")
                      : t("Update")}
                </button>
              )}
            {showOwnerControls && usageOf(runner) && (
              <button
                className="settings-btn"
                onClick={() =>
                  void handleDrain(runner, Boolean(usageOf(runner)!.drained_at))
                }
                disabled={usageBusy === runner.id}
              >
                {usageBusy === runner.id
                  ? usageOf(runner)!.drained_at
                    ? t("Undraining…")
                    : t("Draining…")
                  : usageOf(runner)!.drained_at
                    ? t("Undrain")
                    : t("Drain")}
              </button>
            )}
            {showOwnerControls && usageOf(runner) && (
              <button
                className="settings-btn"
                onClick={() => void handleStopUsage(runner)}
                disabled={
                  usageBusy === runner.id || usageOf(runner)!.active_leases === 0
                }
              >
                {usageBusy === runner.id ? t("Stopping…") : t("Stop usage")}
              </button>
            )}
            <button
              className="settings-btn settings-btn--danger"
              onClick={() => void handleRevoke(runner)}
              disabled={revoking === runner.id}
            >
              {revoking === runner.id ? t("Revoking…") : t("Revoke")}
            </button>
          </div>
        ) : (
          <button
            className="settings-btn"
            onClick={() => void handleArchive(runner)}
            disabled={archiving === runner.id}
            title={t("Hide this revoked device")}
          >
            {archiving === runner.id ? t("Archiving…") : t("Archive")}
          </button>
        )}
      </div>
      {dataOptInEnabled && dataPolicyFor === runner.id && (
        <RunnerDataPolicyPanel client={client} runnerId={runner.id} />
      )}
      </Fragment>
    );
  }

  return (
    <section className="section">
      {import.meta.env.VITE_ATO_DISTRIBUTION !== "selfhost" && (
        <p className="settings-action-desc"><Message message={"These are your personal runners. Ato Cloud capacity and updates are managed by Ato."} /></p>
      )}
      {accountLoading && <EmptyState message="Checking account session…" />}

      {!accountLoading && signedOut && (
        <div className="settings-group">
          <EmptyState message="Sign in to your Ato account to see connected runners." />
          <button className="settings-btn empty-state-action" onClick={onAccountSignIn}><Message message={"Sign In"} /></button>
        </div>
      )}

      {!accountLoading && !signedOut && error && (
        <EmptyState message={`Could not load runners: ${error}`} />
      )}

      {!accountLoading && !signedOut && !error && runners && runners.length === 0 && !loading && (
        <ConnectRunnerGuide variant="primary" client={client} />
      )}

      {!accountLoading && !signedOut && runners && runners.length > 0 && (
        <div className="settings-group">
          {active.length > 0 ? (
            active.map(renderRunner)
          ) : (
            <EmptyState message="No active runners." />
          )}
        </div>
      )}

      {!accountLoading && !signedOut && revoked.length > 0 && (
        <div className="section-extra">
          <button
            className="settings-btn"
            onClick={() => setShowRevoked((v) => !v)}
            aria-expanded={showRevoked}
          >
            {showRevoked ? t("Hide revoked") : t("Show revoked ({{value0}})", { value0: revoked.length })}
          </button>
          {showRevoked && (
            <div className="settings-group section-extra-body">
              {revoked.map(renderRunner)}
            </div>
          )}
        </div>
      )}

      {!accountLoading && !signedOut && runners && runners.length > 0 && (
        <div className="section-extra">
          <button
            className="settings-btn"
            onClick={() => setShowConnectGuide((v) => !v)}
            aria-expanded={showConnectGuide}
          >
            {showConnectGuide ? t("Hide") : t("Connect a new runner")}
          </button>
          {showConnectGuide && <ConnectRunnerGuide variant="secondary" client={client} />}
        </div>
      )}
    </section>
  );
}
