import { computeClient } from "@/components/personal-apps/computeClient";
import type { VolumeOperationView } from "@/components/personal-apps/types";

const POLL_MS = 2_000;
/** A checkpoint of a large volume can take a while; a stop can too. */
const WAIT_LIMIT_MS = 10 * 60_000;

export function volumeOperationFinished(op: VolumeOperationView): boolean {
  return (
    op.status === "succeeded" ||
    op.status === "failed" ||
    op.status === "interrupted"
  );
}

/**
 * Follow a volume operation to its end. Each read also moves it forward on
 * the server, so polling is what carries it from "waiting for the app to
 * stop" to the Runner doing the work.
 */
export async function waitForVolumeOperation(
  instanceId: string,
  operation: VolumeOperationView,
  onChange: (op: VolumeOperationView) => void,
  signal?: AbortSignal,
): Promise<VolumeOperationView> {
  let current = operation;
  onChange(current);
  const deadline = Date.now() + WAIT_LIMIT_MS;
  while (!volumeOperationFinished(current)) {
    if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
    if (Date.now() > deadline) break;
    await new Promise((resolve) => setTimeout(resolve, POLL_MS));
    current = (await computeClient.readVolumeOperation(instanceId, current.id))
      .operation;
    onChange(current);
  }
  return current;
}

/** What a person reads for an operation's state. */
export function volumeOperationLabel(op: VolumeOperationView): string {
  const what =
    op.kind === "checkpoint"
      ? "Checkpoint"
      : op.kind === "restore"
        ? "Restore"
        : "Deleting data";
  switch (op.status) {
    case "waiting_for_stop":
      return `${what}: stopping the app…`;
    case "running":
      return `${what}: in progress…`;
    case "succeeded":
      return `${what}: done.`;
    case "interrupted":
      return op.kind === "checkpoint"
        ? `${what}: interrupted. Your data was not changed. Try again.`
        : `${what}: interrupted. The data is either unchanged or fully replaced, never partly. Try again.`;
    case "failed":
      return `${what}: failed (${volumeErrorText(op.error)}).`;
  }
}

/** Server codes about volumes, in words. Unknown codes pass through. */
export function volumeErrorText(code: string | null | undefined): string {
  switch (code) {
    case "state_volume_retained":
      return "This app's data is stored on its Runner. Delete that data first, then remove the app.";
    case "state_volume_operation_in_progress":
      return "Another operation on this data is still running.";
    case "state_volume_runner_unavailable":
      return "The Runner that stores this data is not available right now.";
    case "state_volume_maintenance":
      return "The app can't open while its data is being saved or restored.";
    case "state_volume_missing":
      return "This data is no longer on its Runner.";
    case "state_writer_quarantined":
      return "The previous run could not be confirmed stopped.";
    case "restore_hold_generation_mismatch":
      return "This restore approval is stale. Refresh and review the latest restore.";
    case "restore_hold_operation_active":
      return "Wait until the restore finishes before allowing network access.";
    case "state_checkpoint_too_large":
      return "The data is too large for a checkpoint.";
    default:
      return code ?? "unknown error";
  }
}
