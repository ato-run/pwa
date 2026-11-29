import { describe, it, expect } from "vitest";
import {
  normalizePendingConsent,
  normalizePreviewResponse,
  normalizePreviewRunStart,
  normalizePreviewContinuation,
  normalizeRunResponse,
  normalizeCloudUsage,
  runOpenUrl,
  runnerOpenUrl,
  withAppViewToken,
} from "./runs";

describe("normalizePreviewContinuation (ADR-3)", () => {
  const offered = {
    available: true,
    resume_mode: "live_extend",
    state: "offered",
    options: ["sign_in", "cloud_subscription"],
    generation: 2,
    applied_generation: 2,
    expires_at: "2026-07-14T09:10:00.000Z",
    offer_at: "2026-07-14T09:09:00.000Z",
    grace_expires_at: null,
  };

  it("normalizes the canonical snake_case response", () => {
    expect(normalizePreviewContinuation(offered)).toEqual({
      available: true,
      resumeMode: "live_extend",
      state: "offered",
      options: ["sign_in", "cloud_subscription"],
      generation: 2,
      appliedGeneration: 2,
      expiresAt: "2026-07-14T09:10:00.000Z",
      offerAt: "2026-07-14T09:09:00.000Z",
      graceExpiresAt: null,
    });
  });

  it("accepts the transitional continuation envelope + camelCase fields", () => {
    expect(
      normalizePreviewContinuation({
        continuation: {
          available: true,
          resumeMode: "live_extend",
          state: "external",
          options: ["sign_in"],
          generation: 1,
          appliedGeneration: 1,
          expiresAt: "2026-07-14T09:10:00.000Z",
          offerAt: null,
          graceExpiresAt: "2026-07-14T09:15:00.000Z",
        },
      }).state,
    ).toBe("external");
  });

  it("accepts applying before runner ACK even when grace is not projected yet", () => {
    expect(
      normalizePreviewContinuation({
        ...offered,
        state: "applying",
        generation: 3,
        applied_generation: 2,
        grace_expires_at: null,
      }),
    ).toMatchObject({
      available: true,
      state: "applying",
      generation: 3,
      appliedGeneration: 2,
      graceExpiresAt: null,
    });
  });

  it.each([
    { ...offered, resume_mode: "checkpoint" },
    { ...offered, state: "new_server_state" },
    { ...offered, options: ["sign_in", "unknown_option"] },
    { ...offered, expires_at: "not-a-date" },
    { ...offered, applied_generation: 3 },
    { ...offered, state: "applying" },
    { ...offered, offer_at: null },
  ])("fails closed for malformed actionable responses", (raw) => {
    expect(normalizePreviewContinuation(raw)).toEqual({
      available: false,
      resumeMode: null,
      state: "unavailable",
      options: [],
      generation: 0,
      appliedGeneration: 0,
      expiresAt: null,
      offerAt: null,
      graceExpiresAt: null,
    });
  });

  it("preserves a non-actionable expired terminal state", () => {
    expect(
      normalizePreviewContinuation({
        available: false,
        resume_mode: null,
        state: "expired",
        options: [],
        generation: 2,
        applied_generation: 2,
        expires_at: "2026-07-14T09:10:00.000Z",
        offer_at: null,
        grace_expires_at: null,
      }),
    ).toMatchObject({
      available: false,
      state: "expired",
      generation: 2,
      appliedGeneration: 2,
      expiresAt: "2026-07-14T09:10:00.000Z",
    });
  });

  it("does not tear down a live surface for a partial expired response", () => {
    expect(
      normalizePreviewContinuation({
        available: false,
        state: "expired",
        generation: 2,
        applied_generation: 2,
        expires_at: null,
      }).state,
    ).toBe("unavailable");
  });
});

describe("normalizeCloudUsage", () => {
  it("keeps only the percentage and IGNORES any raw credit fields", () => {
    const u = normalizeCloudUsage({
      used_percent: 40,
      renews_at: "2026-07-01",
      plan_label: "Pro",
      // The backend must never need to send these — and if it does, we drop them.
      credits_used: 1500,
      monthly_limit_credits: 2500,
      cost_cents: 980,
    });
    expect(u).toEqual({
      usedPercent: 40,
      renewsAt: "2026-07-01",
      planLabel: "Pro",
      atLimit: false,
    });
    // The raw ledger values never survive normalization.
    const json = JSON.stringify(u);
    expect(json).not.toContain("1500");
    expect(json).not.toContain("2500");
    expect(json).not.toContain("980");
    expect(json.toLowerCase()).not.toContain("credit");
    expect(json.toLowerCase()).not.toContain("cost");
  });

  it("reads the live ato-api contract shape { percentUsed, resetAt, limitState }", () => {
    const u = normalizeCloudUsage({
      percentUsed: 92,
      resetAt: "2026-07-01T00:00:00.000Z",
      limitState: "near_limit",
    });
    expect(u).toEqual({
      usedPercent: 92,
      renewsAt: "2026-07-01T00:00:00.000Z",
      planLabel: null,
      limitState: "near_limit",
      atLimit: false,
    });
  });

  it("treats limitState=at_limit as at-limit even below 100%", () => {
    // The server is authoritative for the limit bucket.
    const u = normalizeCloudUsage({ percentUsed: 80, limitState: "at_limit" });
    expect(u?.atLimit).toBe(true);
    expect(u?.limitState).toBe("at_limit");
  });

  it("ignores an unknown limitState value rather than trusting it", () => {
    const u = normalizeCloudUsage({ percentUsed: 10, limitState: "exploded" });
    expect(u?.limitState).toBeUndefined();
    expect(u?.atLimit).toBe(false);
  });

  it("clamps 0–100, flags at-limit, and returns null on unparseable input", () => {
    expect(normalizeCloudUsage({ percentUsed: 130 })).toMatchObject({
      usedPercent: 100,
      atLimit: true,
    });
    expect(normalizeCloudUsage({ usedPercent: 130 })).toMatchObject({
      usedPercent: 100,
      atLimit: true,
    });
    expect(normalizeCloudUsage({ used_percent: 0 })?.atLimit).toBe(false);
    expect(normalizeCloudUsage(null)).toBeNull();
    expect(normalizeCloudUsage({})).toBeNull();
    expect(normalizeCloudUsage({ percentUsed: "nope" })).toBeNull();
  });
});

describe("normalizePreviewResponse", () => {
  it("preview_consumes_nested_contract", () => {
    const norm = normalizePreviewResponse({
      preview_id: "prev_1",
      contract: {
        previewId: "prev_1",
        requestedPlacement: "auto",
        selectedPlacement: "cloud",
        eligiblePlacements: [
          { placement: "cloud", available: true, blockers: [] },
          {
            placement: "local",
            available: false,
            blockers: ["needs_desktop_companion"],
          },
        ],
        blockers: [],
        trustGate: { status: "allowed" },
        estimatedMode: "ready",
      },
    });
    expect(norm.selectedPlacement).toBe("cloud");
    expect(norm.previewId).toBe("prev_1");
    expect(norm.estimatedMode).toBe("ready");
    expect(norm.trustGate).toEqual({
      status: "allowed",
      reason: undefined,
      message: undefined,
    });
    // String blockers become { code }.
    const local = norm.eligiblePlacements.find((p) => p.placement === "local");
    expect(local?.blockers[0]).toEqual({
      code: "needs_desktop_companion",
      message: undefined,
    });
    expect(norm.canRunManaged).toBe(true);
  });

  it("preview_carries_estimatedUsagePercent_on_eligible_placements", () => {
    const norm = normalizePreviewResponse({
      contract: {
        selectedPlacement: "cloud",
        eligiblePlacements: [
          {
            placement: "cloud",
            available: true,
            blockers: [],
            estimatedUsagePercent: { min: 3, max: 5 },
          },
          {
            placement: "local",
            available: true,
            blockers: [],
            // snake_case accepted; equal min/max preserved.
            estimated_usage_percent: { min: 2, max: 2 },
          },
        ],
        blockers: [],
        trustGate: { status: "allowed" },
        estimatedMode: "ready",
      },
    });
    expect(
      norm.eligiblePlacements.find((p) => p.placement === "cloud")
        ?.estimatedUsagePercent,
    ).toEqual({ min: 3, max: 5 });
    expect(
      norm.eligiblePlacements.find((p) => p.placement === "local")
        ?.estimatedUsagePercent,
    ).toEqual({ min: 2, max: 2 });
    // Absent when the server omits it.
    const norm2 = normalizePreviewResponse({
      contract: {
        selectedPlacement: "cloud",
        eligiblePlacements: [
          { placement: "cloud", available: true, blockers: [] },
        ],
        blockers: [],
        estimatedMode: "ready",
      },
    });
    expect(norm2.eligiblePlacements[0].estimatedUsagePercent).toBeUndefined();
  });

  it("preview_top_level_fields_still_work_as_compatibility_fallback", () => {
    const norm = normalizePreviewResponse({
      selectedPlacement: "cloud",
      blockers: [],
      estimatedMode: "ready",
    });
    expect(norm.selectedPlacement).toBe("cloud");
    // Trust gate absent → tolerated; managed run still offered.
    expect(norm.trustGate.status).toBe("absent");
    expect(norm.canRunManaged).toBe(true);
  });

  it("prefers contract over top-level when both present", () => {
    const norm = normalizePreviewResponse({
      selectedPlacement: "local",
      estimatedMode: "not_ready",
      contract: {
        selectedPlacement: "cloud",
        blockers: [],
        estimatedMode: "ready",
      },
    });
    expect(norm.selectedPlacement).toBe("cloud");
    expect(norm.estimatedMode).toBe("ready");
  });

  it("preview_without_contract_or_ready_mode_does_not_offer_managed_run", () => {
    expect(normalizePreviewResponse({}).canRunManaged).toBe(false);
    expect(
      normalizePreviewResponse({
        contract: { selectedPlacement: "cloud", blockers: [] },
      }).canRunManaged,
    ).toBe(false);
    expect(
      normalizePreviewResponse({
        contract: {
          selectedPlacement: "cloud",
          blockers: [],
          estimatedMode: "not_ready",
        },
      }).canRunManaged,
    ).toBe(false);
  });

  it("preview_trust_unknown_does_not_offer_managed_run", () => {
    const norm = normalizePreviewResponse({
      contract: {
        selectedPlacement: "cloud",
        blockers: [],
        estimatedMode: "ready",
        trustGate: { status: "unknown", reason: "not_evaluated" },
      },
    });
    expect(norm.trustGate.status).toBe("unknown");
    expect(norm.canRunManaged).toBe(false);
  });

  it("blocked trust gate is never runnable and maps legacy state", () => {
    const norm = normalizePreviewResponse({
      contract: {
        selectedPlacement: "cloud",
        blockers: [],
        estimatedMode: "ready",
        trustGate: { state: "requires_review", message: "Pending." },
      },
    });
    expect(norm.trustGate).toEqual({
      status: "blocked",
      reason: "requires_review",
      message: "Pending.",
    });
    expect(norm.canRunManaged).toBe(false);
  });

  it("a blocker keeps the managed run off even when otherwise ready", () => {
    const norm = normalizePreviewResponse({
      contract: {
        selectedPlacement: "cloud",
        blockers: ["cloud_substrate_unavailable"],
        estimatedMode: "provisioning_unavailable",
        trustGate: { status: "unknown", reason: "not_evaluated" },
      },
    });
    expect(norm.blockers).toEqual([
      { code: "cloud_substrate_unavailable", message: undefined },
    ]);
    expect(norm.canRunManaged).toBe(false);
  });

  // ── Public Preview Runner v0 offer (ato#1006, C1) ──────────────────────────
  it("offer_absent_yields_null (legacy servers)", () => {
    expect(normalizePreviewResponse({}).offer).toBeNull();
    // An unrecognized kind is dropped (fails closed to null).
    expect(
      normalizePreviewResponse({ offer: { offer: "bogus", cta: "Go" } }).offer,
    ).toBeNull();
  });

  it("offer_run_now_normalizes_free_preview_lane", () => {
    const norm = normalizePreviewResponse({
      offer: {
        offer: "run_now",
        cta: "Run",
        lane: "free_preview",
        limit_seconds: 180,
        login_required: false,
      },
    });
    expect(norm.offer).toEqual({
      offer: "run_now",
      cta: "Run",
      lane: "free_preview",
      limitSeconds: 180,
      login_required: false,
      message: undefined,
    });
  });

  it("offer_busy_carries_message_and_no_lane_details", () => {
    const norm = normalizePreviewResponse({
      offer: {
        offer: "busy",
        cta: "Try again",
        lane: "free_preview",
        login_required: false,
        message: "Free runners are busy. Try again in a moment.",
      },
    });
    expect(norm.offer?.offer).toBe("busy");
    expect(norm.offer?.cta).toBe("Try again");
    expect(norm.offer?.limitSeconds).toBeNull();
    expect(norm.offer?.message).toBe(
      "Free runners are busy. Try again in a moment.",
    );
  });

  it("offer_unsupported_has_null_cta_and_lane", () => {
    const norm = normalizePreviewResponse({
      offer: {
        offer: "unsupported",
        cta: null,
        lane: null,
        login_required: false,
      },
    });
    expect(norm.offer).toEqual({
      offer: "unsupported",
      cta: null,
      lane: null,
      limitSeconds: null,
      login_required: false,
      message: undefined,
    });
  });
});

describe("normalizePreviewRunStart (ato#1006 POST /v1/preview-runs)", () => {
  it("maps a minted-lease 201 body (run_id + app_url + limit + offer)", () => {
    const s = normalizePreviewRunStart({
      run_id: "prv_1",
      control_token: "tok_1",
      app_view_token: "ato_av_once",
      status_url: "/v1/runs/prv_1",
      app_url: "https://runner.example/__ato_app/",
      limit_seconds: 180,
      offer: {
        offer: "run_now",
        cta: "Run",
        lane: "free_preview",
        limit_seconds: 180,
        login_required: false,
      },
    });
    expect(s.runId).toBe("prv_1");
    expect(s.controlToken).toBe("tok_1");
    expect(s.appViewToken).toBe("ato_av_once");
    expect(s.statusUrl).toBe("/v1/runs/prv_1");
    expect(s.appUrl).toBe("https://runner.example/__ato_app/");
    expect(s.limitSeconds).toBe(180);
    expect(s.offer?.offer).toBe("run_now");
    expect(s.offer?.lane).toBe("free_preview");
  });

  it("maps a no-lease body (offer only) to a null runId + the fresh offer", () => {
    const s = normalizePreviewRunStart({
      offer: {
        offer: "busy",
        cta: "Try again",
        lane: "free_preview",
        login_required: false,
        message: "Free runners are busy. Try again in a moment.",
      },
    });
    expect(s.runId).toBeNull();
    expect(s.appUrl).toBeNull();
    expect(s.controlToken).toBeNull();
    expect(s.limitSeconds).toBeNull();
    expect(s.offer?.offer).toBe("busy");
  });

  it("tolerates an empty/garbage body (all null, no throw)", () => {
    expect(normalizePreviewRunStart(null)).toEqual({
      runId: null,
      appUrl: null,
      appViewToken: null,
      statusUrl: null,
      controlToken: null,
      limitSeconds: null,
      offer: null,
      delivery: null,
    });
  });

  it("maps a static web delivery to the delivery + nulls, never an offer", () => {
    const s = normalizePreviewRunStart({
      delivery: {
        kind: "static_web",
        app_url:
          "https://p-nv35hwtqtjly43ky6uguxd4m6xcu4ilyeaecc5u27mbujheonora.atousercontent.com/",
        host_label: "p-nv35hwtqtjly43ky6uguxd4m6xcu4ilyeaecc5u27mbujheonora",
        manifest_digest: `sha256:${"a".repeat(64)}`,
        materialization_id:
          "swm_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
        capsule_revision_id: "caprev_1",
        environment: "production",
        immutable: true,
      },
      run_id: null,
      status_url: null,
      control_token: null,
      app_view_token: null,
      limit_seconds: null,
      offer: null,
    });
    expect(s.delivery?.kind).toBe("static_web");
    expect(s.delivery?.appUrl).toContain("atousercontent.com");
    expect(s.delivery?.hostLabel).toMatch(/^p-[a-z2-7]{52}$/);
    // A static success is NEVER an offer, and never looks like a missing lease.
    expect(s.offer).toBeNull();
    expect(s.runId).toBeNull();
    expect(s.controlToken).toBeNull();
  });

  it("fails closed on a malformed delivery (treated as no delivery)", () => {
    expect(
      normalizePreviewRunStart({ delivery: { kind: "static_web" } }).delivery,
    ).toBeNull();
    expect(
      normalizePreviewRunStart({
        delivery: {
          kind: "static_web",
          app_url: "https://x",
          environment: "staging",
        },
      }).delivery,
    ).toBeNull();
  });
});

describe("withAppViewToken", () => {
  it("binds the in-memory token to the exact app-proxy URL", () => {
    expect(
      withAppViewToken(
        "https://01example.stg-app.ato.run/?route=game",
        "ato_av_once",
      ),
    ).toBe(
      "https://01example.stg-app.ato.run/?route=game&app_view_token=ato_av_once",
    );
  });
});

describe("normalizeRunResponse + runOpenUrl", () => {
  it("maps run_id and derives launch/visible urls from the urls array", () => {
    const run = normalizeRunResponse({
      run_id: "run_9",
      status: "ready",
      placement: "local",
      urls: [{ kind: "local", url: "capsule://acme/widget@1.0.0" }],
    });
    expect(run.id).toBe("run_9");
    expect(run.launch_url).toBe("capsule://acme/widget@1.0.0");
    expect(run.user_visible_url).toBeNull();
  });

  it("derives user_visible_url from a public urls entry", () => {
    const run = normalizeRunResponse({
      run_id: "run_9",
      status: "ready",
      urls: [{ kind: "public", url: "https://app.example/run_9" }],
    });
    expect(run.user_visible_url).toBe("https://app.example/run_9");
    expect(runOpenUrl(run)).toBe("https://app.example/run_9");
  });

  it("run_open_url_uses_urls_array_fallback", () => {
    // No explicit launch_url / user_visible_url, an unknown kind, and a
    // scheme-less url (neither http nor a deep-link scheme) so neither derived
    // field matches: runOpenUrl still falls back to the first usable urls[] entry.
    const run = normalizeRunResponse({
      id: "run_3",
      status: "ready",
      urls: [{ kind: "something-new", url: "handoff/run_3" }],
    });
    expect(run.launch_url).toBeNull();
    expect(run.user_visible_url).toBeNull();
    expect(runOpenUrl(run)).toBe("handoff/run_3");
  });

  it("prefers explicit top-level launch_url over urls", () => {
    const run = normalizeRunResponse({
      id: "run_4",
      status: "ready",
      launch_url: "capsule://explicit",
      user_visible_url: "https://app.example/x",
      urls: [{ kind: "public", url: "https://app.example/from-array" }],
    });
    expect(runOpenUrl(run)).toBe("capsule://explicit");
  });
});

describe("normalizeRunResponse ready_url", () => {
  it("passes_explicit_ready_url_through_and_derives_from_ready_kind", () => {
    const explicit = normalizeRunResponse({
      id: "r1",
      status: "ready",
      ready_url: "https://oci-a1.example.com/",
      urls: [],
    });
    expect(explicit.ready_url).toBe("https://oci-a1.example.com/");

    const derived = normalizeRunResponse({
      id: "r2",
      status: "ready",
      urls: [{ kind: "ready", url: "https://oci-a1.example.com/" }],
    });
    expect(derived.ready_url).toBe("https://oci-a1.example.com/");

    const absent = normalizeRunResponse({
      id: "r3",
      status: "ready",
      urls: [],
    });
    expect(absent.ready_url).toBeNull();
  });
});

describe("normalizeRunResponse app_url + runnerOpenUrl", () => {
  it("passes explicit app_url through and derives from the 'app' url kind", () => {
    const explicit = normalizeRunResponse({
      id: "r1",
      status: "ready",
      app_url: "https://01k.app.ato.run/",
      urls: [],
    });
    expect(explicit.app_url).toBe("https://01k.app.ato.run/");

    const derived = normalizeRunResponse({
      id: "r2",
      status: "ready",
      urls: [{ kind: "app", url: "https://01k.app.ato.run/" }],
    });
    expect(derived.app_url).toBe("https://01k.app.ato.run/");

    const absent = normalizeRunResponse({
      id: "r3",
      status: "ready",
      urls: [],
    });
    expect(absent.app_url).toBeNull();
  });

  it("runnerOpenUrl prefers app_url, falls back to ready_url, else null", () => {
    expect(
      runnerOpenUrl({
        app_url: "https://x.app.ato.run/",
        ready_url: "https://raw/",
      }),
    ).toBe("https://x.app.ato.run/");
    expect(runnerOpenUrl({ app_url: null, ready_url: "https://raw/" })).toBe(
      "https://raw/",
    );
    expect(runnerOpenUrl({ ready_url: "https://raw/" })).toBe("https://raw/");
    expect(runnerOpenUrl({ app_url: null, ready_url: null })).toBeNull();
    expect(runnerOpenUrl({})).toBeNull();
  });
});

describe("normalizePendingConsent (P4-A)", () => {
  const complete = {
    consent_ref: "blake3:abc",
    status: "pending",
    scoped_id: "community/hello-capsule",
    version: "0.3.0",
    target_label: "main",
    policy_segment_hash: "blake3:seg",
    provisioning_policy_hash: "blake3:prov",
    summary: "network: api.example.com\nfs-rw: /data",
    requested_at: "2026-06-11T00:00:00Z",
    expires_at: "2026-06-11T00:10:00Z",
  };

  it("surfaces a complete payload with the full 5-tuple", () => {
    const pc = normalizePendingConsent(complete);
    expect(pc).not.toBeNull();
    expect(pc).toMatchObject({
      consent_ref: "blake3:abc",
      scoped_id: "community/hello-capsule",
      version: "0.3.0",
      target_label: "main",
      policy_segment_hash: "blake3:seg",
      provisioning_policy_hash: "blake3:prov",
      summary: "network: api.example.com\nfs-rw: /data",
    });
  });

  it("allows an empty summary (present, not absent)", () => {
    const pc = normalizePendingConsent({ ...complete, summary: "" });
    expect(pc).not.toBeNull();
    expect(pc?.summary).toBe("");
  });

  it("fails closed on missing/malformed fields (no partial policy)", () => {
    expect(normalizePendingConsent(null)).toBeNull();
    expect(normalizePendingConsent({})).toBeNull();
    // missing summary entirely
    expect(
      normalizePendingConsent({ ...complete, summary: undefined }),
    ).toBeNull();
    // missing a 5-tuple field
    expect(
      normalizePendingConsent({ ...complete, target_label: undefined }),
    ).toBeNull();
    // non-blake3 policy hash
    expect(
      normalizePendingConsent({ ...complete, policy_segment_hash: "deadbeef" }),
    ).toBeNull();
    // non-blake3 consent_ref
    expect(
      normalizePendingConsent({ ...complete, consent_ref: "deadbeef" }),
    ).toBeNull();
  });

  it("normalizeRunResponse surfaces pending_consent, null when absent", () => {
    const run = normalizeRunResponse({
      id: "r1",
      status: "needs_consent",
      urls: [],
      pending_consent: complete,
    });
    expect(run.pending_consent?.consent_ref).toBe("blake3:abc");

    const noConsent = normalizeRunResponse({
      id: "r2",
      status: "ready",
      urls: [],
    });
    expect(noConsent.pending_consent).toBeNull();
  });
});
