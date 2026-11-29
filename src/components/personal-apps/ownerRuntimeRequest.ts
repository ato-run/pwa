/** Operational DTOs only. The API/Rust authority validates the complete K/D/request. */
export interface RuntimeSource {
  content_ref: string;
  archive_digest: string;
  archive_bytes: number;
  closure_ref: string;
}
export interface FormationSourcePointer {
  source_archive_job_id: string;
  binding_digest: string;
}
export interface RuntimeSourceTransfer {
  source: RuntimeSource;
  source_origin: {
    result: import("./sourceArchiveTypes").SourceArchiveEvidence;
    source_selection: import("./sourceArchiveTypes").PinnedGithubSelection;
  };
  formation_started: false;
}
export interface RuntimeRequestCreated {
  satisfy_id: string;
  search_id: string;
}
const record = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);

export function runtimeSourceMatches(value: unknown, source: RuntimeSource): boolean {
  return record(value) && Object.keys(value).length === 4 &&
    value.content_ref === source.content_ref &&
    value.archive_digest === source.archive_digest &&
    value.archive_bytes === source.archive_bytes &&
    value.closure_ref === source.closure_ref;
}

/** No canonicalization, reference calculation or missing-field generation. */
export function readOwnerRuntimeRequest(text: string, source: RuntimeSource): Record<string, unknown> {
  if (new TextEncoder().encode(text).length > 256 * 1024)
    throw Error("runtime_request_too_large");
  let value: unknown;
  try { value = JSON.parse(text); } catch { throw Error("runtime_request_invalid_json"); }
  if (!record(value) || value.protocol !== "ato.runtime-network/0" ||
      typeof value.search_id !== "string" || !value.search_id ||
      typeof value.contract_ref !== "string" || typeof value.base_contract_ref !== "string" ||
      !record(value.base_contract) || !Array.isArray(value.authorized_derivations) ||
      !record(value.runtime_constraint) || !record(value.bindings) ||
      !record(value.policy) || !record(value.budget) ||
      "source_archive_job_id" in value || "binding_digest" in value || "source_archive_origin" in value)
    throw Error("runtime_request_invalid");
  if (!runtimeSourceMatches(value.source, source)) throw Error("runtime_request_source_mismatch");
  return value;
}
