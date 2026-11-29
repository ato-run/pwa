import { useEffect, useRef, useState } from "react";
import { computeClient } from "@/components/personal-apps/computeClient";
import type { VolumeOperationView, VolumeSummary } from "@/components/personal-apps/types";
import { volumeErrorText, volumeOperationLabel, waitForVolumeOperation } from "@/components/personal-apps/volumeOperations";
import { t } from "@/i18n/locale";

function errorText(cause: unknown): string {
  const { code, details } = cause as { code?: string; details?: { blockers?: unknown } };
  if (code === "state_volume_retained") return t("Delete this app's data first. Its data is stored on its Runner.");
  if (code !== "instance_not_stopped") return t(volumeErrorText(code));
  // The server names what it is still waiting for; a host operator needs it.
  const blockers = Array.isArray(details?.blockers) ? ` (${details.blockers.map(String).join(", ")})` : "";
  return t("Stop this app and wait until it has stopped, then try again.") + blockers;
}

/**
 * Two separate, confirmed steps for a stopped app: delete the data its Runner
 * holds, then remove the app. The server refuses both while anything of the
 * app can still run.
 */
export default function InstanceRemoval({ instanceId, volume, onChanged, onRemoved }: {
  instanceId: string;
  volume: VolumeSummary | null;
  onChanged: () => void;
  onRemoved: () => void;
}) {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [operation, setOperation] = useState<VolumeOperationView | null>(null);
  const [error, setError] = useState("");
  const abort = useRef<AbortController | null>(null);
  useEffect(() => () => abort.current?.abort(), []);
  // A volume recorded missing holds nothing; any other one still has bytes.
  const hasData = volume?.status === "ready" || volume?.status === "provisioning";

  async function run(step: (signal: AbortSignal) => Promise<void>) {
    const controller = new AbortController();
    abort.current = controller;
    setConfirming(false);
    setBusy(true);
    setError("");
    try {
      await step(controller.signal);
    } catch (cause) {
      if (!controller.signal.aborted) setError(errorText(cause));
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }
  const deleteData = () => run(async signal => {
    const result = await computeClient.resetState(instanceId);
    if (result.status === "deleting") await waitForVolumeOperation(instanceId, result.operation, setOperation, signal);
    onChanged();
  });
  const remove = () => run(async () => {
    await computeClient.remove(instanceId);
    onRemoved();
  });

  return <>
    {operation && <p role="status">{volumeOperationLabel(operation)}</p>}
    {error && <p role="alert">{error}</p>}
    {confirming ? <div role="alertdialog">
      <p>{hasData
        ? t("Delete this data from its Runner, including its checkpoints? This cannot be undone.")
        : t("Remove this app? Its data is deleted and its network addresses are released. This cannot be undone.")}</p>
      <div className="section-actions">
        <button type="button" onClick={() => void (hasData ? deleteData() : remove())}>{hasData ? t("Delete data") : t("Remove app")}</button>
        <button type="button" onClick={() => setConfirming(false)}>{t("Cancel")}</button>
      </div>
    </div> : <button type="button" disabled={busy || Boolean(volume?.active_operation)} onClick={() => setConfirming(true)}>
      {hasData ? t("Delete data") : t("Remove app")}
    </button>}
  </>;
}
