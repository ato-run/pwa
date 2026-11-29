import { t, useLocale, getLocale } from "@/i18n/locale";
import { Message } from "@/i18n/Message";
import { useEffect, useRef, useState } from "react";
import { Loader2 } from "lucide-react";

import { computeClient } from "@/components/personal-apps/computeClient";
import { dataSizeLabel } from "@/components/personal-apps/DataPanel";
import type {
  VolumeOperationView,
  VolumeSummary,
} from "@/components/personal-apps/types";
import {
  volumeErrorText,
  volumeOperationFinished,
  volumeOperationLabel,
  waitForVolumeOperation,
} from "@/components/personal-apps/volumeOperations";

function dateTime(iso: string | null): string {
  if (!iso) return "—";
  const at = new Date(iso.includes("T") ? iso : `${iso.replace(" ", "T")}Z`);
  return Number.isNaN(at.getTime())
    ? "—"
    : at.toLocaleString(getLocale(), {
        year: "numeric",
        month: "short",
        day: "numeric",
        hour: "numeric",
        minute: "2-digit",
      });
}

/**
 * The saved data of an App whose data lives in a volume on its Runner:
 * where it stands, and the operations that act on it. Each operation first
 * stops the app, and the app can't open until it ends.
 */
export default function VolumeDataControls({
  instanceId,
  volume,
  onChanged,
}: {
  instanceId: string;
  volume: VolumeSummary;
  onChanged: () => void;
}) {
  useLocale();
  const [operation, setOperation] = useState<VolumeOperationView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [restoring, setRestoring] = useState(false);
  const [releasing, setReleasing] = useState(false);
  const [target, setTarget] = useState<string>(
    volume.checkpoints[0]?.revision_id ?? "",
  );
  const abort = useRef<AbortController | null>(null);

  useEffect(() => () => abort.current?.abort(), []);

  const follow = async (started: VolumeOperationView) => {
    abort.current?.abort();
    const controller = new AbortController();
    abort.current = controller;
    try {
      await waitForVolumeOperation(instanceId, started, setOperation, controller.signal);
      onChanged();
    } catch (cause) {
      if ((cause as { name?: string }).name !== "AbortError") {
        setError(volumeErrorText((cause as { code?: string }).code));
      }
    }
  };

  // An operation already under way (started here or elsewhere) is followed.
  const activeId = volume.active_operation?.id;
  useEffect(() => {
    if (!activeId || operation?.id === activeId) return;
    void computeClient
      .readVolumeOperation(instanceId, activeId)
      .then(({ operation: current }) => follow(current))
      .catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeId, instanceId]);

  const busy = Boolean(operation && !volumeOperationFinished(operation));
  const heldRestore = [
    operation,
    ...volume.recent_operations.filter((candidate) => candidate.id !== operation?.id),
  ].find(
    (candidate): candidate is VolumeOperationView =>
      candidate?.kind === "restore" &&
      volumeOperationFinished(candidate) &&
      candidate.recovery_hold?.status === "active",
  ) ?? null;

  const run = async (start: () => Promise<{ operation: VolumeOperationView }>) => {
    setError(null);
    setRestoring(false);
    try {
      const { operation: started } = await start();
      await follow(started);
    } catch (cause) {
      setError(volumeErrorText((cause as { code?: string }).code));
    }
  };

  const releaseRestore = async () => {
    if (!heldRestore?.recovery_hold) return;
    setError(null);
    setReleasing(true);
    try {
      await computeClient.releaseRestoreHold(
        instanceId,
        heldRestore.id,
        heldRestore.recovery_hold.generation,
      );
      setOperation({
        ...heldRestore,
        recovery_hold: { ...heldRestore.recovery_hold, status: "released" },
      });
      onChanged();
    } catch (cause) {
      setError(volumeErrorText((cause as { code?: string }).code));
    } finally {
      setReleasing(false);
    }
  };

  return (
    <div className="volume-data">
      <dl className="app-panel-facts">
        <dt><Message message={"Stored"} /></dt>
        <dd>
          {volume.status === "missing"
            ? t("No longer on its Runner")
            : volume.status === "none"
              ? t("Nothing stored yet")
              : t("On this app's Runner")}
        </dd>
        <dt><Message message={"Size"} /></dt>
        <dd>
          {volume.usage_bytes === null ? "—" : dataSizeLabel(volume.usage_bytes)}
          {volume.capacity_bytes
            ? t(" of {{value0}}", { value0: dataSizeLabel(volume.capacity_bytes) })
            : ""}
        </dd>
        <dt><Message message={"Last checkpoint"} /></dt>
        <dd>
          {volume.checkpoints[0]
            ? dateTime(volume.checkpoints[0].created_at)
            : t("None")}
        </dd>
      </dl>

      {operation ? (
        <p className="app-panel-note" role="status">
          {busy ? <Loader2 size={14} className="personal-apps-spin" aria-hidden /> : null}{" "}
          {volumeOperationLabel(operation)}
        </p>
      ) : null}
      {error ? (
        <div className="wizard-alert wizard-alert--danger" role="alert">
          {t(error)}
        </div>
      ) : null}

      {heldRestore ? (
        <div className="app-panel-confirm" role="status">
          <p><Message message={"The app stays stopped and network access stays off after restore. Allow them only after you have reviewed this restored data."} /></p>
          <div className="app-panel-confirm-actions">
            <button
              type="button"
              className="wizard-btn wizard-btn--primary"
              disabled={releasing}
              onClick={() => void releaseRestore()}
            >
              {releasing ? t("Allowing…") : t("Allow network access")}
            </button>
          </div>
        </div>
      ) : null}

      {restoring ? (
        <div className="app-panel-confirm" role="alertdialog">
          <label className="volume-data-restore">
            <Message message={"Restore to"} /><select
              value={target}
              onChange={(event) => setTarget(event.target.value)}
              disabled={busy}
            >
              {volume.checkpoints.map((checkpoint) => (
                <option key={checkpoint.revision_id} value={checkpoint.revision_id}>
                  {dateTime(checkpoint.created_at)} ·{" "}
                  {dataSizeLabel(checkpoint.byte_size)}
                </option>
              ))}
            </select>
          </label>
          <p><Message message={"Everything saved after this checkpoint is replaced. The app stops while the data is restored."} /></p>
          <div className="app-panel-confirm-actions">
            <button
              type="button"
              className="wizard-btn wizard-btn--danger"
              disabled={busy || !target}
              onClick={() =>
                void run(() => computeClient.restoreCheckpoint(instanceId, target))
              }
            ><Message message={"Restore"} /></button>
            <button
              type="button"
              className="wizard-btn wizard-btn--ghost"
              disabled={busy}
              onClick={() => setRestoring(false)}
            ><Message message={"Cancel"} /></button>
          </div>
        </div>
      ) : (
        <div className="app-panel-confirm-actions">
          <button
            type="button"
            className="wizard-btn wizard-btn--ghost app-panel-action"
            disabled={busy || volume.status !== "ready"}
            onClick={() => void run(() => computeClient.createCheckpoint(instanceId))}
          ><Message message={"Create checkpoint"} /></button>
          <button
            type="button"
            className="wizard-btn wizard-btn--ghost app-panel-action"
            disabled={
              busy || volume.status !== "ready" || volume.checkpoints.length === 0
            }
            onClick={() => setRestoring(true)}
          ><Message message={"Restore…"} /></button>
        </div>
      )}
    </div>
  );
}
