/**
 * Settings -> 実行環境: the host administrator's execution devices.
 *
 * One compact row per Runner — its name, the server-derived online state, the
 * platform it reports and how many of this account's apps run there. A row is
 * a place: choosing it opens the Runner's own screen, where its operations
 * live. Capability strings and per-device buttons are deliberately absent
 * here; they belong to that screen.
 *
 * Enrollment is the existing one-time-code flow (ConnectRunnerGuide), opened
 * from the heading's button. Revoked devices stay behind their own toggle, as
 * they always have.
 */
import { ArrowLeft, ChevronRight, Plus, Server } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";

import type { Navigate } from "@/app/extensions/types";
import {
  type RunnersApiClient,
  type RunnerDevice,
  type RunnerUsage,
} from "@/api/runnersClient";
import ConnectRunnerGuide from "@/components/ConnectRunnerGuide";
import { t, useLocale } from "@/i18n/locale";
import { useRunnerClient } from "./runnerClient";
import { platformLine, runnerName } from "./runnerDisplay";
import "./runnersSettings.css";

interface RunnersSettingsPageProps {
  navigate: Navigate;
  /** Injected in tests; the page owns a cookie-session client otherwise. */
  client?: RunnersApiClient;
}

/** One Runner. A button, because choosing it goes to that Runner's screen. */
function RunnerRow({
  runner,
  usage,
  onOpen,
}: {
  runner: RunnerDevice;
  usage: RunnerUsage | undefined;
  onOpen: () => void;
}) {
  const platform = platformLine(runner, usage?.surface);
  return (
    <button
      type="button"
      className="runner-row"
      data-runner={runner.id}
      onClick={onOpen}
    >
      <span className="runner-row-icon" aria-hidden="true">
        <Server size={18} />
      </span>
      <span className="runner-row-body">
        <span className="runner-row-title">
          <span className="runner-row-name">
            {runnerName(runner.display_name)}
            {runner.status === "revoked" ? t(" (revoked)") : ""}
          </span>
          <span className="runner-row-status">
            <span
              className={
                runner.online
                  ? "status-dot status-dot--ready"
                  : "status-dot status-dot--stopped"
              }
              aria-hidden="true"
            />
            {runner.online ? t("Online") : t("Offline")}
          </span>
        </span>
        {platform ? (
          <span className="runner-row-platform">{platform}</span>
        ) : null}
      </span>
      {runner.status === "active" && usage ? (
        <span className="runner-row-running">
          <strong>{usage.active_leases}</strong>
          <span>{t("running")}</span>
        </span>
      ) : null}
      <ChevronRight size={18} className="runner-row-chevron" aria-hidden="true" />
    </button>
  );
}

/**
 * The list screen. Usage is read per active Runner because the row's count and
 * reachability both come from `GET /v1/runners/:id/usage`; a device that does
 * not answer simply shows no count (the server decides, the PWA never guesses).
 */
export default function RunnersSettingsPage({
  navigate,
  client,
}: RunnersSettingsPageProps) {
  useLocale();
  const api = useRunnerClient(client);
  const [runners, setRunners] = useState<RunnerDevice[] | null>(null);
  const [usage, setUsage] = useState<Record<string, RunnerUsage>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [showRevoked, setShowRevoked] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);
  const alive = useRef(true);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const list = await api.listRunners();
      if (!alive.current) return;
      const next = list.filter(
        (runner) => runner.management_kind !== "ato_managed",
      );
      setRunners(next);
      const active = next.filter((runner) => runner.status === "active");
      const entries = await Promise.all(
        active.map(async (runner) => {
          try {
            return [runner.id, await api.getRunnerUsage(runner.id)] as const;
          } catch {
            // No usage read means no count and no reachability: never invent
            // either one from a device that did not answer.
            return null;
          }
        }),
      );
      if (!alive.current) return;
      const loaded: Record<string, RunnerUsage> = {};
      for (const entry of entries) if (entry) loaded[entry[0]] = entry[1];
      setUsage(loaded);
    } catch (cause) {
      if (alive.current) {
        setError(cause instanceof Error ? cause.message : String(cause));
      }
    } finally {
      if (alive.current) setLoading(false);
    }
  }, [api]);

  useEffect(() => {
    alive.current = true;
    void load();
    return () => {
      alive.current = false;
    };
  }, [load]);

  const list = runners ?? [];
  const active = list.filter((runner) => runner.status === "active");
  const revoked = list.filter((runner) => runner.status === "revoked");
  const empty = runners !== null && list.length === 0;
  const showGuide = guideOpen || empty;

  return (
    <section className="settings-page">
      <button
        type="button"
        className="settings-back"
        onClick={() => navigate("/settings")}
      >
        <ArrowLeft size={16} aria-hidden="true" />
        {t("Settings")}
      </button>

      <div className="runners-page-heading">
        <div className="settings-page-heading">
          <h1>{t("Execution environments")}</h1>
          <p>{t("Manage the runners that host your apps.")}</p>
        </div>
        <button
          type="button"
          className="settings-button settings-button--primary"
          aria-expanded={showGuide}
          onClick={() => setGuideOpen((open) => !open)}
        >
          <Plus size={16} aria-hidden="true" />
          {t("Add runner")}
        </button>
      </div>

      {loading && runners === null ? (
        <p className="settings-action-desc" role="status">
          {t("Loading…")}
        </p>
      ) : null}

      {error ? (
        <div className="settings-error" role="alert">
          <span>{t("Could not load runners: {{value0}}", { value0: error })}</span>
          <button
            type="button"
            className="settings-link"
            onClick={() => void load()}
          >
            {t("Try again")}
          </button>
        </div>
      ) : null}

      {!error && active.length > 0 ? (
        <div className="runners-list">
          {active.map((runner) => (
            <RunnerRow
              key={runner.id}
              runner={runner}
              usage={usage[runner.id]}
              onOpen={() =>
                navigate("/settings/runners/" + encodeURIComponent(runner.id))
              }
            />
          ))}
        </div>
      ) : null}

      {!error && revoked.length > 0 ? (
        <div className="runners-revoked">
          <button
            type="button"
            className="settings-button"
            aria-expanded={showRevoked}
            onClick={() => setShowRevoked((shown) => !shown)}
          >
            {showRevoked
              ? t("Hide revoked devices")
              : t("Show revoked ({{value0}})", { value0: revoked.length })}
          </button>
          {showRevoked ? (
            <div className="runners-list runners-list--revoked">
              {revoked.map((runner) => (
                <RunnerRow
                  key={runner.id}
                  runner={runner}
                  usage={usage[runner.id]}
                  onOpen={() =>
                    navigate(
                      "/settings/runners/" + encodeURIComponent(runner.id),
                    )
                  }
                />
              ))}
            </div>
          ) : null}
        </div>
      ) : null}

      {showGuide && runners !== null ? (
        <div className="runners-connect">
          <ConnectRunnerGuide
            variant={empty ? "primary" : "secondary"}
            client={api}
          />
        </div>
      ) : null}
    </section>
  );
}
