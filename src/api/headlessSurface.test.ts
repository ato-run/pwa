/**
 * A running Computation with no surface.
 *
 * The bug this closes: a launch reported `ready` with no surface was read as
 * "a surface has not arrived yet", so the client polled forever and showed
 * "Starting app…" for a process that was already running — and never offered
 * Stop, because the Stop control was gated behind a surface appearing.
 *
 * The distinction is a property of the WORKLOAD, not of where it runs. A
 * hosted background process describes itself exactly the same way.
 */

import { describe, expect, it } from "vitest";

import surfaceFixtures from "./fixtures/session-surface-v1.json";
import {
  HEADLESS_SURFACE_PROFILE,
  SESSION_SURFACE_CONTRACT_VERSION,
  sessionSurfaceFromEnvelope,
} from "./sessionSurface";

const headless = {
  surface_contract_version: SESSION_SURFACE_CONTRACT_VERSION,
  surface: { descriptor: { kind: "none", profile: HEADLESS_SURFACE_PROFILE } },
};

describe("headless session surface", () => {
  it("parses without access information", () => {
    // The one shape defined by having nothing to connect to; requiring access
    // would reject exactly the case it describes.
    const surface = sessionSurfaceFromEnvelope(headless);
    expect(surface?.kind).toBe("none");
  });

  it("is a definite answer, not a pending one", () => {
    // Non-null is what tells the caller to stop waiting.
    expect(sessionSurfaceFromEnvelope(headless)).not.toBeNull();
  });

  it("rejects an unknown headless profile rather than assuming this one", () => {
    const surface = sessionSurfaceFromEnvelope({
      ...headless,
      surface: { descriptor: { kind: "none", profile: "something.else.v9" } },
    });
    expect(surface?.kind).toBe("unsupported");
  });

  it("still reports an absent surface as pending", () => {
    // No `surface` key and no app_url is genuinely "nothing yet", and null is
    // how the client is told to keep waiting. The headless kind must not
    // swallow that case — otherwise every slow hosted start would be
    // misreported as a workload that shows nothing.
    expect(
      sessionSurfaceFromEnvelope({
        surface_contract_version: SESSION_SURFACE_CONTRACT_VERSION,
      }),
    ).toBeNull();
  });
});

/**
 * The contract regression that justifies staying on v1.
 *
 * `none` is an ADDITIVE variant: no existing variant changes meaning, and a
 * client that has never heard of it degrades to `unsupported` — visible and
 * safe — rather than rejecting the payload or rendering something wrong. These
 * four cases are the evidence for that claim, kept as code so the claim cannot
 * quietly stop being true.
 */
describe("Session Surface Contract v1 compatibility", () => {
  const v1 = SESSION_SURFACE_CONTRACT_VERSION;

  it("absent surface → pending, not a decision", () => {
    expect(sessionSurfaceFromEnvelope({ surface_contract_version: v1 })).toBeNull();
  });

  it("kind none → presentation decided, no surface", () => {
    const surface = sessionSurfaceFromEnvelope(headless);
    expect(surface?.kind).toBe("none");
    expect(surface).not.toHaveProperty("access");
  });

  it("a future unknown kind → unsupported, never a parse failure", () => {
    // This is the whole basis for not bumping the version: an older client
    // meeting a newer variant lands here, not in an exception or a wrong
    // render.
    const surface = sessionSurfaceFromEnvelope({
      surface_contract_version: v1,
      surface: {
        descriptor: { kind: "holographic", profile: "ato.holo-surface.v1" },
        access: { connect_url: "https://example.test" },
      },
    });
    expect(surface?.kind).toBe("unsupported");
  });

  it("known web semantics are unchanged", () => {
    // The shared canonical fixture, so this asserts against the same payload
    // the rest of the contract suite does rather than a hand-rolled one.
    const surface = sessionSurfaceFromEnvelope(
      surfaceFixtures.canonical_web_wins,
    );
    expect(surface?.kind).toBe("web");
  });

  it("a legacy app_url response still synthesizes a Web surface", () => {
    const surface = sessionSurfaceFromEnvelope({
      app_url: "https://example.test/app",
    });
    expect(surface?.kind).toBe("web");
  });
});