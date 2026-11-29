export interface PortableFormationResult {
  formation_kind: string | null;
  schema_profile: string | null;
  contract_ref: string | null;
  derivation_ref: string | null;
  portable_bundle_sha256: string | null;
  portable_bundle_artifact_ref: string | null;
  fully_satisfied: boolean | null;
}
/** The result must belong to a terminal successful Formation response. */
export interface FormationJobSnapshot {
  job_id: string;
  status: string;
  compute_id: string | null;
  compute_schema_id: string | null;
  failure: string | null;
  result?: PortableFormationResult | null;
  gpu_verification?: {
    status: string;
    available: boolean;
    cleanup_pending: boolean;
    started_at?: string;
  } | null;
}

export class FormationJobError extends Error {}

/** Shared by Add and Update. Schema presence alone is never a success signal. */
export function completedFormationSchema(
  job: Pick<FormationJobSnapshot, "status" | "compute_schema_id" | "failure">,
): string | null {
  if (typeof job.failure === "string" && job.failure.length > 0)
    throw new FormationJobError(job.failure);
  switch (job.status) {
    case "ready":
    case "succeeded":
      if (
        typeof job.compute_schema_id === "string" &&
        job.compute_schema_id.length > 0
      )
        return job.compute_schema_id;
      throw new FormationJobError(
        "formation_result_missing: the build finished but produced no usable version. Nothing was changed — try again.",
      );
    case "queued":
    case "running":
      if (job.compute_schema_id)
        throw new FormationJobError(
          "formation_protocol_error: an unfinished build returned a version. Nothing was changed.",
        );
      return null;
    case "failed":
      throw new FormationJobError(
        "The app could not be built from this source.",
      );
    default:
      throw new FormationJobError(
        `formation_protocol_error: unexpected build status "${job.status}". Nothing was changed — try again.`,
      );
  }
}
