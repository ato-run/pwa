/** Physical source output. This is never a Schema or Contract verification receipt. */
export interface PinnedGithubSelection {
  kind: "git_hub";
  owner: string;
  repository: string;
  requested_ref: string;
  resolved_commit_sha: string;
  subdirectory: string;
}
export interface SourceArchiveCreated {
  formation_job_id: string;
  job_digest: string;
  source_selection: PinnedGithubSelection;
  stage: "source_materialization";
  formation_started: false;
  deduplicated: boolean;
}
export interface SourceArchiveEvidence {
  kind: "source_archive";
  status: "source_materialized";
  job_id: string;
  attempt_id: string;
  attempt_fence: number;
  job_digest: string;
  binding_digest: string;
  source_revision_id: string;
  source_materialization_id: string;
  archive_descriptor: {
    archive_format_version:
      | "ato.source-archive.raw-tar-gzip/1"
      | "ato.source-archive.raw-tar-zstd/1"
      | "ato.source-archive.raw-tar/1";
    source_archive_digest: string;
    size_bytes: number;
    source_tree_digest: string;
    resolver_contract_version:
      | "ato.source-resolver.v1"
      | "ato.source-resolver.v2";
    subdirectory: string;
    source_closure_ref: string;
    observed_file_count: number;
    observed_uncompressed_bytes: number;
  };
}
export interface SourceArchiveAdmission {
  environment: string;
  formation_job_id: string;
  source_selection: PinnedGithubSelection;
  status:
    | "pending"
    | "failed"
    | "cancelled"
    | "unknown"
    | "approval_required"
    | "approved";
  source_evidence: SourceArchiveEvidence | null;
  private_formation_source?: Omit<ApprovedGithubArchiveSource, "requested_outputs"> | null;
  archive_reference_eligible: boolean;
  blocked_reasons: string[];
  formation_started: false;
}
export interface ApprovedGithubArchiveSource {
  kind: "github";
  url: string;
  ref: string;
  subdirectory: string;
  source_archive_job_id: string;
  requested_outputs: ["process_workspace"] | ["portable_application"];
}
export function sameSourceSelection(
  a: PinnedGithubSelection,
  b: PinnedGithubSelection,
): boolean {
  return (
    a?.kind === "git_hub" &&
    b?.kind === "git_hub" &&
    a.owner === b.owner &&
    a.repository === b.repository &&
    a.requested_ref === b.requested_ref &&
    a.resolved_commit_sha === b.resolved_commit_sha &&
    a.subdirectory === b.subdirectory
  );
}
/** UI guard only. The server repeats owner, approval and actual storage admission. */
function hasMeasuredSource(
  created: SourceArchiveCreated,
  admission: SourceArchiveAdmission | null,
): boolean {
  const result = admission?.source_evidence;
  const descriptor = result?.archive_descriptor;
  const measured = (value: unknown, max: number) =>
    typeof value === "number" &&
    Number.isSafeInteger(value) &&
    value >= 0 &&
    !Object.is(value, -0) &&
    value <= max;
  return (
    !!admission &&
    Array.isArray(admission.blocked_reasons) &&
    admission.formation_job_id === created.formation_job_id &&
    sameSourceSelection(created.source_selection, admission.source_selection) &&
    /^[a-f0-9]{40}$/.test(created.source_selection.resolved_commit_sha) &&
    result?.kind === "source_archive" &&
    result.status === "source_materialized" &&
    result.job_id === created.formation_job_id &&
    result.job_digest === created.job_digest &&
    !!descriptor &&
    descriptor.subdirectory === created.source_selection.subdirectory &&
    [
      "ato.source-archive.raw-tar-gzip/1",
      "ato.source-archive.raw-tar-zstd/1",
      "ato.source-archive.raw-tar/1",
    ].includes(descriptor.archive_format_version) &&
    ["ato.source-resolver.v1", "ato.source-resolver.v2"].includes(
      descriptor.resolver_contract_version,
    ) &&
    measured(descriptor.observed_file_count, 50_000) &&
    measured(descriptor.observed_uncompressed_bytes, 512 * 1024 * 1024) &&
    (descriptor.observed_file_count !== 0 ||
      descriptor.observed_uncompressed_bytes === 0)
  );
}

/** The shared publication lane retains its existing approval gate. */
export function eligibleSourceArchive(created: SourceArchiveCreated, admission: SourceArchiveAdmission | null): boolean {
  return hasMeasuredSource(created, admission) && admission?.status === "approved" &&
    admission.archive_reference_eligible === true && admission.blocked_reasons.length === 0;
}

/** Private admission is owner-scoped and independent of shared approval. */
export function eligiblePrivateSourceArchive(created: SourceArchiveCreated, admission: SourceArchiveAdmission | null): boolean {
  if (!hasMeasuredSource(created, admission) || !admission?.private_formation_source) return false;
  if (!["approved", "approval_required"].includes(admission.status) || admission.formation_started !== false) return false;
  const source = admission.private_formation_source;
  const selection = created.source_selection;
  return source.kind === "github" &&
    source.url === `https://github.com/${selection.owner}/${selection.repository}` &&
    source.ref === selection.resolved_commit_sha &&
    source.subdirectory === selection.subdirectory &&
    source.source_archive_job_id === created.formation_job_id;
}
