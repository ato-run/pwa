/**
 * Settings -> 実行環境 -> one Runner.
 *
 * The screen answers three questions: what is running there now, how the
 * device is connected, and what the device reported it can do. Everything that
 * acts on the Runner lives in the header's "…" menu, and every destructive
 * operation is confirmed in an in-app dialog that names the apps it affects —
 * no window.confirm, and nothing offered that the API would refuse.
 *
 * Run-level controls are deliberately absent: the running-app row links to the
 * app's own details, where start, stop and restart already live.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import type { Navigate } from "@/app/extensions/types";
import { legacyInstanceDetailTarget } from "@/app/routing/appDetailsUrl";
import { internalLinkProps } from "@/app/routing/internalLink";
import {
  RunnersApiError,
  type RunnersApiClient,
  type RunnerDevice,
  type RunnerRun,
  type RunnerUsage,
} from "@/api/runnersClient";
import { AppIcon } from "@/components/personal-apps/AppIcon";
import { iconImageUrl } from "@/components/personal-apps/computeClient";
import { refreshMyApps, useMyApps } from "@/components/personal-apps/myAppsStore";
import { surfaceOpenAction } from "@/components/personal-apps/surfaceOpen";
import type { PersonalApp } from "@/components/personal-apps/types";
import { handleDetailTabKeys } from "@/components/personal-apps/appDetail/tabs";
import { ConfirmDialog, SettingsPage } from "@/components/settings/SettingsUI";
import { t, useLocale } from "@/i18n/locale";
import { useRunnerClient } from "./runnerClient";
import {
  groupCapabilities,
  lastSeenLabel,
  platformLabel,
  reachabilityLabel,
  runPolicyLabel,
  runStateLabel,
  runnerKindLabel,
  runnerName,
} from "./runnerDisplay";
import "./runnersSettings.css";

/**
 * The self-hosted open is the Library's own: a same-origin form POST to the
 * host's grant route, in a new tab. `rel` is kept as a statement of intent
 * even though browsers honour it on links; the target is what opens the tab.
 */
const NEW_TAB_FORM = { target: "_blank", rel: "noopener" } as const;

type Tab = "apps" | "connection" | "capabilities";
type Dialog = "drain" | "undrain" | "stop" | "revoke";
type RunsState = "loading" | "ready" | "unsupported" | "error";

interface RunnerDetailPageProps {
  runnerId: string;
  navigate: Navigate;
  /** Injected in tests; the page owns a cookie-session client otherwise. */
  client?: RunnersApiClient;
}

/** The name the Library gives this run's app, or the run's own. */
function runDisplayName(
  run: RunnerRun,
  apps: ReadonlyMap<string, PersonalApp>,
): string {
  const app = run.instance_id ? apps.get(run.instance_id) : undefined;
  return app?.display_name || run.display_name || t("App");
}

function RunRow({
  run,
  name,
  app,
  navigate,
}: {
  run: RunnerRun;
  name: string;
  app: PersonalApp | undefined;
  navigate: Navigate;
}) {
  // Another account's run: it is named here, never by us. No actions — this
  // viewer has no authority over it.
  if (!run.own) {
    return (
      <div className="runner-run-row" data-run={run.run_id}>
        <div className="runner-run-main">
          <span className="runner-run-name">{t("Another account’s app")}</span>
        </div>
      </div>
    );
  }
  const policy = runPolicyLabel(run.runtime_policy);
  return (
    <div className="runner-run-row" data-run={run.run_id}>
      <AppIcon
        name={name}
        seed={app?.compute_id ?? run.instance_id ?? run.run_id}
        size={36}
        color={app?.icon_color ?? null}
        glyph={app?.icon_glyph ?? null}
        imageUrl={iconImageUrl(app?.icon_image_path ?? null)}
        listingIconUrl={app?.listing_icon_url ?? null}
      />
      <div className="runner-run-main">
        <span className="runner-run-name">{name}</span>
        <span className="runner-run-meta">
          {runStateLabel(run.state)}
          {policy ? " · " + policy : ""}
        </span>
      </div>
      {run.instance_id ? (
        <div className="runner-run-actions">
          <form
            className="runner-run-open"
            method="post"
            action={surfaceOpenAction(run.instance_id)}
            {...NEW_TAB_FORM}
          >
            <button type="submit" className="settings-button">
              {t("Open")}
            </button>
          </form>
          <a
            className="settings-link"
            {...internalLinkProps(
              legacyInstanceDetailTarget(run.instance_id),
              navigate,
            )}
          >
            {t("Details")}
          </a>
        </div>
      ) : null}
    </div>
  );
}

function RunningApps({
  state,
  runs,
  usage,
  apps,
  navigate,
  onRetry,
}: {
  state: RunsState;
  runs: readonly RunnerRun[];
  usage: RunnerUsage | null;
  apps: ReadonlyMap<string, PersonalApp>;
  navigate: Navigate;
  onRetry: () => void;
}) {
  if (state === "loading") {
    return (
      <p className="settings-action-desc" role="status">
        {t("Loading…")}
      </p>
    );
  }
  // An API that predates GET /v1/runners/:id/runs answers 404. The usage read
  // still knows how many of this account's apps are running, so show that
  // number instead of an error — only the list of names is missing.
  if (state === "unsupported") {
    return usage ? (
      <p className="settings-action-desc">
        {t("Running apps: {{value0}}", { value0: usage.active_leases })}
      </p>
    ) : (
      <div className="settings-error" role="alert">
        <span>{t("Couldn’t load running apps.")}</span>
        <button type="button" className="settings-link" onClick={onRetry}>
          {t("Try again")}
        </button>
      </div>
    );
  }
  if (state === "error") {
    return (
      <div className="settings-error" role="alert">
        <span>{t("Couldn’t load running apps.")}</span>
        <button type="button" className="settings-link" onClick={onRetry}>
          {t("Try again")}
        </button>
      </div>
    );
  }
  if (runs.length === 0) {
    return (
      <p className="settings-action-desc">
        {t("No apps are running on this runner.")}
      </p>
    );
  }
  return (
    <div className="runner-runs">
      {runs.map((run) => (
        <RunRow
          key={run.run_id}
          run={run}
          name={runDisplayName(run, apps)}
          app={run.instance_id ? apps.get(run.instance_id) : undefined}
          navigate={navigate}
        />
      ))}
    </div>
  );
}

function ConnectionFacts({
  runner,
  usage,
  copied,
  onCopy,
}: {
  runner: RunnerDevice;
  usage: RunnerUsage | null;
  copied: boolean;
  onCopy: () => void;
}) {
  const reach = reachabilityLabel(usage?.surface);
  const version = runner.agent_version
    ? "ato v" + runner.agent_version
    : t("Legacy runner — update manually");
  const update = runner.update_requested_version
    ? t("Update requested")
    : runner.update_available
      ? t("Update available")
      : "";
  const assignments = usage
    ? usage.drained_at
      ? t("Paused")
      : t("Accepting")
    : t("Unknown");
  return (
    <dl className="runner-facts">
      <div>
        <dt>{t("Connection")}</dt>
        <dd>{reach ?? t("Unknown")}</dd>
      </div>
      <div>
        <dt>{t("Last seen")}</dt>
        <dd>
          {runner.online ? t("Online") : lastSeenLabel(runner.last_seen_at)}
        </dd>
      </div>
      <div>
        <dt>{t("Version")}</dt>
        <dd>
          {version}
          {update ? " · " + update : ""}
        </dd>
      </div>
      <div>
        <dt>{t("Kind")}</dt>
        <dd>{runnerKindLabel(runner.kind)}</dd>
      </div>
      <div>
        <dt>{t("New assignments")}</dt>
        <dd>{assignments}</dd>
      </div>
      <div>
        <dt>{t("Runner ID")}</dt>
        <dd>
          <code className="runner-id">{runner.id}</code>
          <button type="button" className="settings-link" onClick={onCopy}>
            {copied ? t("Copied") : t("Copy")}
          </button>
        </dd>
      </div>
    </dl>
  );
}

function CapabilitiesList({
  capabilities,
}: {
  capabilities: readonly string[];
}) {
  const groups = groupCapabilities(capabilities);
  if (groups.length === 0) {
    return (
      <p className="settings-action-desc">{t("No capabilities reported.")}</p>
    );
  }
  return (
    <div className="runner-capabilities">
      {groups.map((group) => (
        <section className="runner-capability-group" key={group.name}>
          <h3>{group.name}</h3>
          <ul>
            {group.values.map((value, index) => (
              <li className="mono" key={group.name + ":" + index}>
                {value}
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

export default function RunnerDetailPage({
  runnerId,
  navigate,
  client,
}: RunnerDetailPageProps) {
  useLocale();
  const api = useRunnerClient(client);
  const library = useMyApps();
  const [runner, setRunner] = useState<RunnerDevice | null | undefined>(
    undefined,
  );
  const [usage, setUsage] = useState<RunnerUsage | null>(null);
  const [runs, setRuns] = useState<RunnerRun[]>([]);
  const [runsState, setRunsState] = useState<RunsState>("loading");
  const [tab, setTab] = useState<Tab>("apps");
  const [menuOpen, setMenuOpen] = useState(false);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [loadError, setLoadError] = useState("");
  const [actionError, setActionError] = useState("");
  const [notice, setNotice] = useState("");
  const [copied, setCopied] = useState(false);
  const alive = useRef(true);

  // The Library's launcher snapshot supplies every run's icon and name; a
  // cold visit asks it to fill in once, then leaves it alone.
  useEffect(() => {
    if (library.instances === null && library.error === null) {
      void refreshMyApps();
    }
  }, [library.instances, library.error]);

  const apps = useMemo(() => {
    const byInstance = new Map<string, PersonalApp>();
    for (const app of library.instances ?? []) {
      byInstance.set(app.instance_id, app);
    }
    return byInstance;
  }, [library.instances]);

  const loadRuns = useCallback(async () => {
    setRunsState("loading");
    try {
      const list = await api.getRunnerRuns(runnerId);
      if (!alive.current) return;
      setRuns(list);
      setRunsState("ready");
    } catch (cause) {
      if (!alive.current) return;
      setRunsState(
        cause instanceof RunnersApiError && cause.status === 404
          ? "unsupported"
          : "error",
      );
    }
  }, [api, runnerId]);

  const load = useCallback(
    async (silent = false) => {
      setLoadError("");
      if (!silent) setRunner(undefined);
      try {
        const list = await api.listRunners();
        if (!alive.current) return;
        const found = list.find((item) => item.id === runnerId) ?? null;
        setRunner(found);
        if (!found || found.status !== "active") {
          setUsage(null);
          setRuns([]);
          setRunsState("ready");
          return;
        }
        try {
          const nextUsage = await api.getRunnerUsage(found.id);
          if (alive.current) setUsage(nextUsage);
        } catch {
          // Owner usage controls may be off on this API; the screen then shows
          // no drain/stop entries and no invented online count.
          if (alive.current) setUsage(null);
        }
        await loadRuns();
      } catch (cause) {
        if (alive.current) {
          setRunner(null);
          setLoadError(cause instanceof Error ? cause.message : String(cause));
        }
      }
    },
    [api, runnerId, loadRuns],
  );

  useEffect(() => {
    alive.current = true;
    void load();
    return () => {
      alive.current = false;
    };
  }, [load]);

  const closeDialog = useCallback(() => setDialog(null), []);

  const handleDrain = useCallback(
    async (undrain: boolean) => {
      setBusy(undrain ? "undrain" : "drain");
      setActionError("");
      try {
        const next = undrain
          ? await api.undrainRunner(runnerId)
          : await api.drainRunner(runnerId);
        if (!alive.current) return;
        setUsage(next);
        setDialog(null);
        setNotice(
          undrain
            ? t("New apps are assigned here again.")
            : t("New apps are no longer assigned here."),
        );
      } catch (cause) {
        if (alive.current) {
          setActionError(cause instanceof Error ? cause.message : String(cause));
        }
      } finally {
        if (alive.current) setBusy(null);
      }
    },
    [api, runnerId],
  );

  const handleStop = useCallback(async () => {
    setBusy("stop");
    setActionError("");
    try {
      const result = await api.stopRunnerUsage(runnerId);
      if (!alive.current) return;
      setDialog(null);
      setNotice(
        t("Stop requested for {{value0}} apps.", {
          value0: result.stop_requested,
        }) +
          (result.not_stoppable > 0
            ? " " +
              t("{{value0}} running apps could not be stopped.", {
                value0: result.not_stoppable,
              })
            : ""),
      );
      await loadRuns();
      try {
        const nextUsage = await api.getRunnerUsage(runnerId);
        if (alive.current) setUsage(nextUsage);
      } catch {
        if (alive.current) setUsage(null);
      }
    } catch (cause) {
      if (alive.current) {
        setActionError(cause instanceof Error ? cause.message : String(cause));
      }
    } finally {
      if (alive.current) setBusy(null);
    }
  }, [api, loadRuns, runnerId]);

  const handleRevoke = useCallback(async () => {
    setBusy("revoke");
    setActionError("");
    try {
      await api.revokeRunner(runnerId);
      if (!alive.current) return;
      setDialog(null);
      setNotice(t("Runner unregistered."));
      await load(true);
    } catch (cause) {
      if (alive.current) {
        setActionError(cause instanceof Error ? cause.message : String(cause));
      }
    } finally {
      if (alive.current) setBusy(null);
    }
  }, [api, load, runnerId]);

  const handleUpdate = useCallback(async () => {
    setMenuOpen(false);
    setBusy("update");
    setActionError("");
    try {
      await api.requestRunnerUpdate(runnerId);
      if (!alive.current) return;
      setNotice(t("Update requested"));
      await load(true);
    } catch (cause) {
      if (alive.current) {
        setActionError(cause instanceof Error ? cause.message : String(cause));
      }
    } finally {
      if (alive.current) setBusy(null);
    }
  }, [api, load, runnerId]);

  const handleArchive = useCallback(async () => {
    setMenuOpen(false);
    setBusy("archive");
    setActionError("");
    try {
      await api.archiveRunner(runnerId);
      if (!alive.current) return;
      navigate("/settings/runners", { replace: true });
    } catch (cause) {
      if (alive.current) {
        setActionError(cause instanceof Error ? cause.message : String(cause));
        setBusy(null);
      }
    }
  }, [api, navigate, runnerId]);

  const handleCopyId = useCallback(async () => {
    if (!runner) return;
    try {
      await navigator.clipboard.writeText(runner.id);
      if (!alive.current) return;
      setCopied(true);
      setTimeout(() => {
        if (alive.current) setCopied(false);
      }, 1500);
    } catch {
      if (alive.current) setActionError(t("Couldn’t copy the Runner ID."));
    }
  }, [runner]);

  const title = runner
    ? runnerName(runner.display_name)
    : t("Execution environments");

  const showDrain =
    runner?.status === "active" && usage !== null;
  const showStop = showDrain && (usage?.active_leases ?? 0) > 0;
  const showUpdate = Boolean(
    runner &&
      runner.status === "active" &&
      runner.agent_version &&
      (runner.update_available || runner.update_requested_version),
  );
  const showRevoke = runner?.status === "active";
  const showArchive = runner?.status === "revoked";

  const ownedRuns = runs.filter((run) => run.own);
  const affected = ownedRuns.map((run) => ({
    id: run.run_id,
    name: runDisplayName(run, apps),
  }));
  const hasAlwaysOn = ownedRuns.some(
    (run) => run.runtime_policy === "always_on",
  );

  return (
    <SettingsPage
      title={title}
      backLabel={t("Execution environments")}
      onBack={() => navigate("/settings/runners")}
    >
      {loadError ? (
        <div className="settings-error" role="alert">
          <span>{t("Couldn’t load this runner.")}</span>
          <button
            type="button"
            className="settings-link"
            onClick={() => void load()}
          >
            {t("Try again")}
          </button>
        </div>
      ) : runner === null ? (
        <p className="settings-action-desc">{t("Runner not found")}</p>
      ) : runner === undefined ? (
        <p className="settings-action-desc" role="status">
          {t("Loading…")}
        </p>
      ) : (
        <>
          <div className="runner-detail-bar">
            <span className="runner-detail-status">
              <span
                className={
                  runner.online
                    ? "status-dot status-dot--ready"
                    : "status-dot status-dot--stopped"
                }
                aria-hidden="true"
              />
              {runner.online ? t("Online") : t("Offline")}
              {" · "}
              {[platformLabel(runner.os), platformLabel(runner.arch)]
                .filter(Boolean)
                .join(" ")}
            </span>
            <div className="runner-menu">
              <button
                type="button"
                className="settings-button runner-menu-button"
                aria-label={t("Runner operations")}
                aria-haspopup="menu"
                aria-expanded={menuOpen}
                onClick={() => setMenuOpen((open) => !open)}
              >
                …
              </button>
              {menuOpen ? (
                <div className="runner-menu-list" role="menu">
                  {showDrain ? (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setMenuOpen(false);
                        setDialog(usage?.drained_at ? "undrain" : "drain");
                      }}
                    >
                      {usage?.drained_at
                        ? t("Resume assigning new apps")
                        : t("Stop assigning new apps")}
                    </button>
                  ) : null}
                  {showStop ? (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setMenuOpen(false);
                        setDialog("stop");
                      }}
                    >
                      {t("Stop every app on this runner")}
                    </button>
                  ) : null}
                  {showUpdate ? (
                    <button
                      type="button"
                      role="menuitem"
                      disabled={busy !== null || Boolean(runner.update_requested_version)}
                      onClick={() => void handleUpdate()}
                    >
                      {runner.update_requested_version
                        ? t("Update requested")
                        : t("Request update")}
                    </button>
                  ) : null}
                  {showArchive ? (
                    <button
                      type="button"
                      role="menuitem"
                      disabled={busy !== null}
                      onClick={() => void handleArchive()}
                    >
                      {busy === "archive" ? t("Archiving…") : t("Archive")}
                    </button>
                  ) : null}
                  {showRevoke ? (
                    <button
                      type="button"
                      role="menuitem"
                      className="runner-menu-danger"
                      onClick={() => {
                        setMenuOpen(false);
                        setDialog("revoke");
                      }}
                    >
                      {t("Unregister runner")}
                    </button>
                  ) : null}
                </div>
              ) : null}
            </div>
          </div>

          {notice ? (
            <p className="settings-success" role="status">
              {notice}
            </p>
          ) : null}
          {actionError ? (
            <p className="settings-error" role="alert">
              {actionError}
            </p>
          ) : null}

          <nav
            className="detail-tabs"
            role="tablist"
            aria-label={t("Runner sections")}
            onKeyDown={handleDetailTabKeys}
          >
            {(
              [
                ["apps", "Running apps"],
                ["connection", "Connection details"],
                ["capabilities", "Capabilities"],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={tab === id}
                tabIndex={tab === id ? 0 : -1}
                className={
                  tab === id
                    ? "detail-tab detail-tab--active"
                    : "detail-tab"
                }
                onClick={() => setTab(id)}
              >
                {t(label)}
              </button>
            ))}
          </nav>

          {tab === "apps" ? (
            <RunningApps
              state={runsState}
              runs={runs}
              usage={usage}
              apps={apps}
              navigate={navigate}
              onRetry={() => void loadRuns()}
            />
          ) : null}
          {tab === "connection" ? (
            <ConnectionFacts
              runner={runner}
              usage={usage}
              copied={copied}
              onCopy={() => void handleCopyId()}
            />
          ) : null}
          {tab === "capabilities" ? (
            <CapabilitiesList capabilities={runner.capabilities} />
          ) : null}

          {dialog === "drain" ? (
            <ConfirmDialog
              title={t("Stop assigning new apps?")}
              confirmLabel={t("Stop assigning")}
              onCancel={closeDialog}
              onConfirm={() => void handleDrain(false)}
              busy={busy === "drain"}
            >
              <p>
                {t(
                  "Apps already running keep running. Only new apps stop being assigned to this runner.",
                )}
              </p>
            </ConfirmDialog>
          ) : null}
          {dialog === "undrain" ? (
            <ConfirmDialog
              title={t("Resume assigning new apps?")}
              confirmLabel={t("Resume assigning")}
              tone="primary"
              onCancel={closeDialog}
              onConfirm={() => void handleDrain(true)}
              busy={busy === "undrain"}
            >
              <p>{t("This runner starts accepting new apps again.")}</p>
            </ConfirmDialog>
          ) : null}
          {dialog === "stop" ? (
            <ConfirmDialog
              title={t("Stop every app on this runner?")}
              confirmLabel={t("Stop apps")}
              onCancel={closeDialog}
              onConfirm={() => void handleStop()}
              busy={busy === "stop"}
            >
              <p>
                {t(
                  "A stop is requested for the apps running under this account. They stop once the runner carries it out.",
                )}
              </p>
              {affected.length > 0 ? (
                <ul className="runner-dialog-apps">
                  {affected.map((run) => (
                    <li key={run.id}>{run.name}</li>
                  ))}
                </ul>
              ) : usage && usage.active_leases > 0 ? (
                <p>
                  {t("Running apps: {{value0}}", {
                    value0: usage.active_leases,
                  })}
                </p>
              ) : null}
              {hasAlwaysOn ? (
                <p>{t("Always-on apps may be started again by their policy.")}</p>
              ) : null}
            </ConfirmDialog>
          ) : null}
          {dialog === "revoke" ? (
            <ConfirmDialog
              title={t("Unregister this runner?")}
              confirmLabel={t("Unregister")}
              onCancel={closeDialog}
              onConfirm={() => void handleRevoke()}
              busy={busy === "revoke"}
            >
              <p>
                {t(
                  "The device can no longer connect and must be enrolled again. Apps running on it stop.",
                )}
              </p>
              {affected.length > 0 ? (
                <ul className="runner-dialog-apps">
                  {affected.map((run) => (
                    <li key={run.id}>{run.name}</li>
                  ))}
                </ul>
              ) : null}
            </ConfirmDialog>
          ) : null}
        </>
      )}
    </SettingsPage>
  );
}
