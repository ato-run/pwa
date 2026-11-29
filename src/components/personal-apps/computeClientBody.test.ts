/**
 * What actually goes on the wire.
 *
 * The DOM tests mock the flow, so they never see a request body — and a body
 * that is double-encoded looks identical from up there. This one asserts the
 * bytes: `request()` stringifies for its callers, so a caller that stringifies
 * too sends a JSON *string* where the server expects an object, and every
 * field arrives missing. That shipped once; it does not get to ship twice.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { computeClient } from "@/components/personal-apps/computeClient";

let sent: { url: string; init: RequestInit }[] = [];

beforeEach(() => {
  sent = [];
  vi.stubGlobal(
    "fetch",
    vi.fn((url: string, init: RequestInit) => {
      sent.push({ url: String(url), init });
      return Promise.resolve({
        ok: true,
        status: 200,
        json: () => Promise.resolve({}),
      } as Response);
    }),
  );
});

afterEach(() => vi.unstubAllGlobals());

function bodyOf(index = 0): unknown {
  return JSON.parse(String(sent[index].init.body));
}

describe("compute client request bodies", () => {
  it("sends update-from-upload as an object, not a string of one", async () => {
    await computeClient.updateFromUpload({
      computeId: "cmp_1",
      uploadId: "upl_1",
      fromSchemaId: "csch_s1",
    });
    // The tell: a double-encoded body parses to a STRING.
    expect(typeof bodyOf()).toBe("object");
    expect(bodyOf()).toEqual({
      upload_id: "upl_1",
      from_schema_id: "csch_s1",
    });
    expect(sent[0].url).toContain("/v1/computes/cmp_1/update-from-upload");
  });

  it("sends the apply with the version it expects to be replacing", async () => {
    await computeClient.applySchema({
      instanceId: "cinst_1",
      toSchemaId: "csch_s2",
      expectedFromSchemaId: "csch_s1",
    });
    expect(bodyOf()).toEqual({
      to_schema_id: "csch_s2",
      expected_from_schema_id: "csch_s1",
    });
  });

  it("asks about compatibility with the candidate in the query", async () => {
    await computeClient.schemaCompatibility("cinst_1", "csch_s2");
    expect(sent[0].url).toContain(
      "/v1/compute-instances/cinst_1/schema-compatibility?to_schema_id=csch_s2",
    );
    expect(sent[0].init.body).toBeUndefined();
  });
});

describe("computeClient — auth recovery", () => {
  it("replays a read that got 401 once, after the session is recovered", async () => {
    const recovery = await import("@/auth/authRecovery");
    recovery.resetAuthRecoveryForTests({
      fetchServerState: async () => "signed_in",
      fetchSession: async () => ({ user: { id: "u1" } }),
      createChannel: () => null,
    });
    recovery.noteAuthRecoveryAccountState({ status: "signed_in", session: { user: { id: "u1" } } });
    let calls = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(() => {
        calls += 1;
        return Promise.resolve(
          calls === 1
            ? ({ ok: false, status: 401, json: () => Promise.resolve({ error: "auth_required" }) } as Response)
            : ({ ok: true, status: 200, json: () => Promise.resolve({ instance: { id: "cinst_1" } }) } as Response),
        );
      }),
    );
    const result = await computeClient.get("cinst_1");
    expect(calls).toBe(2);
    expect(result).toEqual({
      instance: { id: "cinst_1", discover_app_id: null },
      publication: undefined,
      can_use_private_source: false,
      can_manage_source: false,
      widgets: [],
    });
    recovery.resetAuthRecoveryForTests();
  });
});
