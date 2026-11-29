import { describe, expect, it } from "vitest";
import { readOwnerRuntimeRequest, runtimeSourceMatches } from "./ownerRuntimeRequest";

const source = {
  content_ref: `sha256:${"a".repeat(64)}`,
  archive_digest: `sha256:${"a".repeat(64)}`,
  archive_bytes: 232,
  closure_ref: `sha256:${"b".repeat(64)}`,
};
const body = () => ({
  protocol: "ato.runtime-network/0",
  search_id: "search_explicit_owner",
  contract_ref: `sha256:${"c".repeat(64)}`,
  base_contract_ref: `sha256:${"d".repeat(64)}`,
  base_contract: { schema: "ato.contract/1", requirements: [] },
  source,
  authorized_derivations: [],
  runtime_constraint: {},
  bindings: {},
  policy: { network: "denied", allow_managed: false },
  budget: { max_attempts: 1, deadline_seconds: 60 },
});
describe("owner-authored Runtime request transport", () => {
  it("preserves the authored K, policy, D and budget without synthesizing fields", () => {
    const request = body();
    expect(readOwnerRuntimeRequest(JSON.stringify(request), source)).toEqual(request);
  });
  it.each(["content_ref", "archive_digest", "archive_bytes", "closure_ref"])(
    "refuses changed %s instead of rewriting the request", (key) => {
      const request = body();
      Object.assign(request.source = { ...source }, { [key]: "changed" });
      expect(() => readOwnerRuntimeRequest(JSON.stringify(request), source)).toThrow();
    },
  );
  it.each([null, [], {}, { ...source, archive_base64: "inline" }, { ...source, extra: true }])(
    "refuses inline/unknown or malformed source %j", (input) => {
      expect(runtimeSourceMatches(input, source)).toBe(false);
    },
  );
  it.each(["null", "[]", "invalid", JSON.stringify({ ...body(), protocol: "other" }), JSON.stringify({ ...body(), source_archive_job_id: "job" }), " ".repeat(262145)])(
    "refuses malformed or operationally extended body", (input) => {
      expect(() => readOwnerRuntimeRequest(input, source)).toThrow();
    },
  );
});
