import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { computeClient } from "./computeClient";
import {
  eligibleSourceArchive,
  type SourceArchiveCreated,
  type SourceArchiveAdmission,
} from "./sourceArchiveTypes";
const created: SourceArchiveCreated = {
  formation_job_id: "fjob_source",
  job_digest: `sha256:${"1".repeat(64)}`,
  stage: "source_materialization",
  formation_started: false,
  deduplicated: false,
  source_selection: {
    kind: "git_hub",
    owner: "owner",
    repository: "repo",
    requested_ref: "main",
    resolved_commit_sha: "a".repeat(40),
    subdirectory: "app",
  },
};
const accepted = (): SourceArchiveAdmission => ({
  environment: "staging",
  formation_job_id: created.formation_job_id,
  source_selection: { ...created.source_selection },
  status: "approved",
  archive_reference_eligible: true,
  blocked_reasons: [],
  formation_started: false,
  source_evidence: {
    kind: "source_archive",
    status: "source_materialized",
    job_id: created.formation_job_id,
    attempt_id: "fatt_source",
    attempt_fence: 1,
    job_digest: created.job_digest,
    binding_digest: `sha256:${"2".repeat(64)}`,
    source_revision_id: "srev_source",
    source_materialization_id: "smat_source",
    archive_descriptor: {
      archive_format_version: "ato.source-archive.raw-tar-gzip/1",
      source_archive_digest: `sha256:${"3".repeat(64)}`,
      size_bytes: 100,
      source_tree_digest: `sha256:${"4".repeat(64)}`,
      resolver_contract_version: "ato.source-resolver.v1",
      subdirectory: "app",
      source_closure_ref: `sha256:${"5".repeat(64)}`,
      observed_file_count: 2,
      observed_uncompressed_bytes: 500,
    },
  },
});
beforeEach(() =>
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => Response.json({})),
  ),
);
afterEach(() => vi.unstubAllGlobals());
describe("physical source client uses the existing authenticated transport", () => {
  it("transfers only the exact owned pointer, then submits the unchanged owner body with a separate query", async () => {
    const pointer = { source_archive_job_id: "job/a & b", binding_digest: `sha256:${"a".repeat(64)}` };
    const body = { protocol: "ato.runtime-network/0", source: { content_ref: "unchanged" }, base_contract: { opaque: true }, budget: { max_attempts: 1 } };
    await computeClient.transferFormationSource(pointer);
    await computeClient.satisfyFormationSource(pointer, body);
    const [transferUrl, transferOptions] = vi.mocked(fetch).mock.calls[0];
    expect(String(transferUrl)).toContain("/v1/runtime-network/sources/from-formation");
    expect(JSON.parse(String(transferOptions?.body))).toEqual(pointer);
    const [submitUrl, options] = vi.mocked(fetch).mock.calls[1];
    const url = new URL(String(submitUrl));
    expect(url.pathname).toBe("/v1/runtime-network/satisfy");
    expect(Object.fromEntries(url.searchParams)).toEqual(pointer);
    expect(JSON.parse(String(options?.body))).toEqual(body);
    expect(options?.method).toBe("POST");
    expect(options?.credentials).toBe("include");
    expect(options?.cache).toBe("no-store");
    expect(vi.mocked(fetch)).toHaveBeenCalledTimes(2);
  });
  it("does not automatically replay an unauthorized runtime mutation", async () => {
    vi.mocked(fetch).mockResolvedValue(Response.json({ error: "auth_required" }, { status: 401 }));
    await expect(computeClient.satisfyFormationSource({ source_archive_job_id: "job", binding_digest: "digest" }, {})).rejects.toThrow("auth_required");
    expect(vi.mocked(fetch)).toHaveBeenCalledTimes(1);
  });
  it("posts source selection without outputs/authoring/approval or double encoding", async () => {
    await computeClient.createSourceArchive(
      {
        url: "https://github.com/owner/repo",
        ref: "main",
        subdirectory: "app",
      },
      { idempotencyKey: "source-request" },
    );
    const [url, options] = vi.mocked(fetch).mock.calls[0];
    expect(String(url)).toContain("/v1/computes/source-archives");
    expect(JSON.parse(String(options?.body))).toEqual({
      source: {
        kind: "github",
        url: "https://github.com/owner/repo",
        ref: "main",
        subdirectory: "app",
      },
    });
    expect(new Headers(options?.headers).get("Idempotency-Key")).toBe(
      "source-request",
    );
    expect(options?.credentials).toBe("include");
    expect(options?.cache).toBe("no-store");
  });
  it("polls one encoded owner job with abort signal", async () => {
    const controller = new AbortController();
    await computeClient.sourceArchiveAdmission("fjob_one/other", {
      signal: controller.signal,
    });
    const [url, options] = vi.mocked(fetch).mock.calls[0];
    expect(String(url)).toContain(
      "/source-archives/fjob_one%2Fother/admission",
    );
    expect(options?.signal).toBeInstanceOf(AbortSignal);
    expect(options?.body).toBeUndefined();
  });
  it("sends explicit process output and immutable owned pointer through from-source", async () => {
    const source = {
      kind: "github" as const,
      url: "https://github.com/owner/repo",
      ref: created.source_selection.resolved_commit_sha,
      subdirectory: "app",
      source_archive_job_id: "fjob_source",
      requested_outputs: ["process_workspace"] as ["process_workspace"],
    };
    await computeClient.formFromSource(
      { source, metadata: { title: "Repo" } },
      { idempotencyKey: "build-request" },
    );
    const [url, options] = vi.mocked(fetch).mock.calls[0];
    expect(String(url)).toContain("/v1/computes/from-source");
    expect(JSON.parse(String(options?.body))).toEqual({
      source,
      metadata: { title: "Repo" },
    });
  });
  it("refuses a previously aborted request before network", async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(
      computeClient.sourceArchiveAdmission("fjob_source", {
        signal: controller.signal,
      }),
    ).rejects.toMatchObject({ name: "AbortError" });
    expect(fetch).not.toHaveBeenCalled();
  });
});
describe("source evidence is separate from build/K readiness", () => {
  it("allows only an explicitly approved exact owned physical result", () =>
    expect(eligibleSourceArchive(created, accepted())).toBe(true));
  it.each([
    "pending",
    "failed",
    "cancelled",
    "unknown",
    "approval_required",
  ] as const)(
    "never enables a build for %s even with stale evidence",
    (status) => {
      const a = accepted();
      a.status = status;
      expect(eligibleSourceArchive(created, a)).toBe(false);
    },
  );
  it.each([
    "null",
    "eligible",
    "blocked",
    "job",
    "commit",
    "selection",
    "evidenceJob",
    "digest",
    "evidence",
  ])("refuses missing/mismatched %s evidence", (kind) => {
    const a = accepted();
    if (kind === "null") {
      expect(eligibleSourceArchive(created, null)).toBe(false);
      return;
    }
    if (kind === "eligible") a.archive_reference_eligible = false;
    if (kind === "blocked")
      a.blocked_reasons = ["source_archive_storage_unavailable"];
    if (kind === "job") a.formation_job_id = "fjob_other";
    if (kind === "commit")
      a.source_selection.resolved_commit_sha = "b".repeat(40);
    if (kind === "selection") a.source_selection.subdirectory = "other";
    if (kind === "evidenceJob") a.source_evidence!.job_id = "fjob_other";
    if (kind === "digest")
      a.source_evidence!.job_digest = `sha256:${"9".repeat(64)}`;
    if (kind === "evidence") a.source_evidence = null;
    expect(eligibleSourceArchive(created, a)).toBe(false);
  });
  it.each([
    "missing_count",
    "missing_bytes",
    "negative",
    "fraction",
    "count_limit",
    "bytes_limit",
    "unsupported_resolver",
    "unsupported_format",
  ])("never treats %s measurements as confirmed", (kind) => {
    const value = accepted(),
      d = value.source_evidence!.archive_descriptor;
    if (kind === "missing_count")
      delete (d as Partial<typeof d>).observed_file_count;
    if (kind === "missing_bytes")
      delete (d as Partial<typeof d>).observed_uncompressed_bytes;
    if (kind === "negative") d.observed_file_count = -1;
    if (kind === "fraction") d.observed_file_count = 1.5;
    if (kind === "count_limit") d.observed_file_count = 50_001;
    if (kind === "bytes_limit")
      d.observed_uncompressed_bytes = 512 * 1024 * 1024 + 1;
    if (kind === "unsupported_resolver")
      (d as { resolver_contract_version: string }).resolver_contract_version =
        "legacy";
    if (kind === "unsupported_format")
      (d as { archive_format_version: string }).archive_format_version =
        "ato.source-archive/v1";
    expect(eligibleSourceArchive(created, value)).toBe(false);
  });
});
