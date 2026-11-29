import { describe, expect, it } from "vitest";
import { completedFormationSchema } from "./formationJob";

describe("Formation result acceptance", () => {
  it.each(["failed", "unknown", "cancelled", "queued", "running", "bogus"])("refuses %s even with a stale Schema ID", (status) => {
    expect(() => completedFormationSchema({status,compute_schema_id:"stale",failure:null})).toThrow();
  });
  it.each(["ready", "succeeded"])("refuses %s with explicit failure, even with an ID", status => {
    expect(() => completedFormationSchema({status,compute_schema_id:"schema",failure:"Contract mismatch."})).toThrow("Contract mismatch.");
  });
  it.each(["ready", "succeeded"])("requires the result on %s", status => {
    expect(() => completedFormationSchema({status,compute_schema_id:null,failure:null})).toThrow(/formation_result_missing/);
    expect(completedFormationSchema({status,compute_schema_id:"schema",failure:null})).toBe("schema");
  });
});
