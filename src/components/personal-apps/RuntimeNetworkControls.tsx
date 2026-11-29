import { t, useLocale } from "@/i18n/locale";
import { Message } from "@/i18n/Message";
import { useState } from "react";
import { Network, Power } from "lucide-react";

import { computeClient } from "@/components/personal-apps/computeClient";
import type { PersonalApp } from "@/components/personal-apps/types";

/** One-line availability derived from the mutable Instance policy. "Starts when opened" is the on_demand default, not a measurement. */
export function policyStatus(app: PersonalApp): string {
  const policy = app.runtime_policy;
  if (!policy || policy.mode === "on_demand") return t("Starts when opened");
  if (policy.desired_state === "stopped") return t("Stopped");
  switch (policy.reconcile_status) {
    case "running":
      return t("Always on");
    case "degraded":
      return t("Needs restart");
    case "waiting":
      return policy.next_restart_at ? t("Restart scheduled") : t("Waiting");
    case "launching":
    case "starting":
      return t("Starting");
    default:
      return t("Stopped");
  }
}

export default function RuntimeNetworkControls({
  app,
  onChanged,
}: {
  app: PersonalApp;
  onChanged: () => Promise<void>;
}) {
  useLocale();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const policy = app.runtime_policy;
  if (!policy || app.execution_class === "Browser") return null;
  const keepsRunning =
    policy.mode === "always_on" && policy.desired_state === "running";
  const retryDegraded = keepsRunning && policy.reconcile_status === "degraded";
  const egress = (app.network_controls?.egress_grants ?? []).filter(
    (grant) => grant.status === "enabled",
  );
  const fixedTcp = (app.network_controls?.fixed_tcp_allocations ?? []).filter(
    (allocation) => allocation.status === "allocated",
  );
  const networkSetupRequired =
    app.setup_required?.code === "tcp_egress_grant_required";

  async function changeAvailability() {
    setBusy(true);
    setError(null);
    try {
      await computeClient.setRuntimePolicy(app.instance_id, {
        mode: keepsRunning && !retryDegraded ? "on_demand" : "always_on",
        desired_state:
          keepsRunning && !retryDegraded ? "stopped" : "running",
      });
      await onChanged();
    } catch (cause) {
      setError(
        (cause as { message?: string }).message ??
          "Availability could not be changed.",
      );
    } finally {
      setBusy(false);
    }
  }

  const canStop = app.execution_class === "Hosted" &&
    (app.runtime_state === "ready" || app.runtime_state === "starting") &&
    !app.prepared_import?.stop_requested_at;

  async function stopApp() {
    setBusy(true);
    setError(null);
    try {
      await computeClient.stop(app.instance_id);
      await onChanged();
    } catch (cause) {
      setError((cause as { message?: string }).message ?? "Stop failed — the session may still be running. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="app-runtime-controls">
      <div className="app-runtime-control-row">
        <span className="app-runtime-control-label">
          <Power size={15} aria-hidden /><Message message={" Availability"} /></span>
        <span>{policyStatus(app)}</span>
        <button
          type="button"
          className="wizard-btn wizard-btn--ghost"
          disabled={busy}
          onClick={() => void changeAvailability()}
        >
          {busy
            ? t("Saving…")
            : keepsRunning && !retryDegraded
              ? t("Use on demand")
              : t("Keep running")}
        </button>
        {canStop ? <button type="button" className="wizard-btn wizard-btn--ghost"
          disabled={busy} onClick={() => void stopApp()}><Message message={"Stop"} /></button> : null}
      </div>
      {networkSetupRequired || egress.length > 0 || fixedTcp.length > 0 ? (
        <div className="app-runtime-network">
          <span className="app-runtime-control-label">
            <Network size={15} aria-hidden /><Message message={" Network"} /></span>
          {networkSetupRequired ? (
            <span><Message message={"Waiting for an operator to approve network access"} /></span>
          ) : null}
          {egress.map((grant) => (
            <span key={grant.binding_id}>
              {grant.service_id} → {grant.destination_cidr}:
              {grant.ports.join(", ")}
            </span>
          ))}
          {fixedTcp.map((allocation) => (
            <span key={allocation.port_id}>
              {allocation.port_id} · {allocation.address}
            </span>
          ))}
        </div>
      ) : null}
      {error ? (
        <p className="app-runtime-control-error" role="alert">
          {t(error)}
        </p>
      ) : null}
    </div>
  );
}
