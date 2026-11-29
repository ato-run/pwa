// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest";
import { sha256 } from "@noble/hashes/sha2.js";

import {
  launchPreparedApplication,
  addStoppedPortableApplication,
  readPreparedImport,
  importPortableApplication,
  importDiscoverPortableApplication,
  importFormationPortableApplication,
  portableApplicationVerificationFor,
  rememberPortableApplicationVerification,
  type PortableImportRecovery,
  selectPortableCandidates,
} from "./portableApplicationClient";
import { PWA_ACCEPTED_SESSION_SURFACES } from "./sessionSurface";
import type { PersonalApp } from "@/components/personal-apps/types";

const app: PersonalApp = {
  instance_id: "cinst_portable",
  compute_id: "cmp_portable",
  schema_id: "csch_portable",
  display_name: "Portable proof",
  default_display_name: "Portable proof",
  icon_color: null,
  icon_glyph: null,
  icon_image_path: null,
  listing_icon_url: null,
  role: "owner",
  origin_kind: "local_upload",
  origin_key: null,
  host_slug: "cinst-proof",
  app_url: "https://cinst-proof.stg-app.ato.run/",
  status: "active",
  created_at: "2026-09-16T00:00:00Z",
  updated_at: "2026-09-16T00:00:00Z",
};

function digestOf(bytes: Uint8Array): string {
  return `sha256:${Array.from(sha256(bytes), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("")}`;
}

const preparedStart = {
  bundle_id: "bundle",
  bundle_sha256: "sha256:bundle",
  root_contract_ref: "sha256:contract",
  derivation_ref: "sha256:derivation",
  placement: { kind: "managed" as const },
  idempotency_key: "prepared-start",
  run_id: null,
  lease_id: null,
  lease_status: null,
  lease_expires_at: null,
  stop_requested_at: null,
  verification_status: "pending" as const,
  verification_receipt: null,
};

/** An older API's strict import schema rejects this client's extra field. */
function rejectsSurfaceField() {
  return Response.json(
    {
      success: false,
      error: {
        issues: [
          {
            code: "unrecognized_keys",
            keys: ["accepted_session_surfaces"],
            path: [],
            message:
              "Unrecognized key(s) in object: 'accepted_session_surfaces'",
          },
        ],
      },
    },
    { status: 400 },
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
  window.sessionStorage.clear();
});

describe("portable application import", () => {
  it("advertises this client's enabled surfaces on an explicit prepared start", async () => {
    const fetcher = vi.fn(async () => Response.json({ import_request: { request_id: "pending", status: "preparing" } }));
    vi.stubGlobal("fetch", fetcher);
    const prepared = { bundle_id: "bundle", bundle_sha256: "sha256:bundle", root_contract_ref: "sha256:contract",
      derivation_ref: "sha256:derivation", placement: { kind: "managed" as const }, idempotency_key: "prepared-start",
      run_id: null, lease_id: null, lease_status: null, lease_expires_at: null, stop_requested_at: null,
      verification_status: "pending" as const, verification_receipt: null };
    await launchPreparedApplication(prepared);
    const init = (fetcher.mock.calls as unknown as Array<[unknown, RequestInit]>)[0][1];
    expect(JSON.parse(String(init.body))).toEqual({ start: true, derivation_ref: prepared.derivation_ref,
      placement: prepared.placement, accepted_session_surfaces: PWA_ACCEPTED_SESSION_SURFACES });
    expect(new Headers(init.headers).get("Idempotency-Key")).toBe("prepared-start");
  });

  it("drops accepted_session_surfaces once when an older API rejects the field", async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(rejectsSurfaceField())
      .mockResolvedValueOnce(
        Response.json({
          import_request: { request_id: "pending", status: "preparing" },
        }),
      );
    vi.stubGlobal("fetch", fetcher);

    await expect(launchPreparedApplication(preparedStart)).resolves.toEqual({
      import_request: { request_id: "pending", status: "preparing" },
    });

    expect(fetcher).toHaveBeenCalledTimes(2);
    const [first, second] = fetcher.mock.calls as unknown as Array<
      [unknown, RequestInit]
    >;
    expect(JSON.parse(String(first[1].body))).toMatchObject({
      start: true,
      accepted_session_surfaces: PWA_ACCEPTED_SESSION_SURFACES,
    });
    expect(JSON.parse(String(second[1].body))).toEqual({
      start: true,
      derivation_ref: preparedStart.derivation_ref,
      placement: preparedStart.placement,
    });
    expect(new Headers(second[1].headers).get("Idempotency-Key")).toBe(
      "prepared-start",
    );
  });

  it("does not resend when the API accepts accepted_session_surfaces", async () => {
    const fetcher = vi.fn(async () =>
      Response.json({
        import_request: { request_id: "pending", status: "preparing" },
      }),
    );
    vi.stubGlobal("fetch", fetcher);

    await launchPreparedApplication(preparedStart);

    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("does not resend after a 400 that is not the surface-field rejection", async () => {
    const fetcher = vi.fn(async () =>
      Response.json({ error: "invalid_import" }, { status: 400 }),
    );
    vi.stubGlobal("fetch", fetcher);

    await expect(launchPreparedApplication(preparedStart)).rejects.toMatchObject(
      { status: 400, code: "invalid_import" },
    );
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("drops accepted_session_surfaces on the hosted import body for an older API", async () => {
    const digest = `sha256:${"a".repeat(64)}`;
    const receipt = {
      schema: "ato.contract-verification-receipt/1" as const,
      bundle_sha256: digest,
      contract_ref: digest,
      derivation_ref: digest,
      target: { kind: "ato-run-hosted" as const },
      observations: [],
      fully_satisfied: true,
    };
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(rejectsSurfaceField())
      .mockResolvedValueOnce(
        Response.json({
          import: {
            bundle_id: "bnd_legacy",
            bundle_sha256: digest,
            root_contract_ref: digest,
            application_ref: digest,
            selected_derivation_ref: digest,
            run_id: "run_legacy",
            lease_id: "lease_legacy",
            verification_status: "verified",
            verification_receipt: receipt,
            surface: {
              status: "ready",
              run_id: "run_legacy",
              lease_id: "lease_legacy",
            },
            instance: app,
          },
        }),
      );
    vi.stubGlobal("fetch", fetcher);

    const result = await importDiscoverPortableApplication(
      {
        bundle_id: "bnd_legacy",
        bundle_sha256: digest,
        contract_ref: digest,
        derivation_ref: digest,
        file_name: "memos.capsule",
      },
      () => {},
      new AbortController().signal,
    );

    expect(result.receipt).toEqual(receipt);
    expect(fetcher).toHaveBeenCalledTimes(2);
    const [first, second] = fetcher.mock.calls as unknown as Array<
      [unknown, RequestInit]
    >;
    expect(String(first[0])).toContain("/bnd_legacy/import-app");
    expect(String(second[0])).toContain("/bnd_legacy/import-app");
    expect(JSON.parse(String(first[1].body))).toMatchObject({
      derivation_ref: digest,
      accepted_session_surfaces: PWA_ACCEPTED_SESSION_SURFACES,
    });
    expect(JSON.parse(String(second[1].body))).toEqual({
      derivation_ref: digest,
    });
    expect(new Headers(second[1].headers).get("Idempotency-Key")).toBe(
      new Headers(first[1].headers).get("Idempotency-Key"),
    );
  });

  it("lets the import request finish when the caller stops waiting", async () => {
    const digest = `sha256:${"a".repeat(64)}`;
    let respond!: (response: Response) => void;
    const fetcher = vi.fn(
      () => new Promise<Response>((resolve) => (respond = resolve)),
    );
    vi.stubGlobal("fetch", fetcher);
    const controller = new AbortController();

    const pending = importDiscoverPortableApplication(
      {
        bundle_id: "bnd_pause",
        bundle_sha256: digest,
        contract_ref: digest,
        derivation_ref: digest,
        file_name: "memos.capsule",
      },
      () => {},
      controller.signal,
    );
    await vi.waitFor(() => expect(fetcher).toHaveBeenCalledTimes(1));
    const [, init] = fetcher.mock.calls[0] as unknown as [unknown, RequestInit];
    expect(init.signal ?? null).toBeNull();
    controller.abort();
    respond(Response.json({ import_request: { status: "pending" } }, { status: 202 }));

    await expect(pending).rejects.toMatchObject({ name: "AbortError" });
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("adds an owned app without launching, then starts its stored placement without resending bindings", async () => {
    const bytes = new TextEncoder().encode('{"index":{"profile":"ato.portable-application/2","version":4}}');
    const placement = { kind: "user_runner" as const, runner_id: "runner-1" };
    const prepared = { ...preparedStart, placement, derivation_ref: `sha256:${"a".repeat(64)}`, idempotency_key: "" };
    const calls: Array<{ body: Record<string, unknown>, key: string | null }> = [];
    vi.stubGlobal("fetch", vi.fn(async (request: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(request), "https://example.test");
      if (url.pathname.endsWith("/prepare")) return Response.json({bundle_id: prepared.bundle_id, upload_required: false, validation_status: "ready"});
      if (url.pathname.endsWith("/prepared-import")) return Response.json({prepared_import: prepared});
      if (url.pathname.endsWith("/import-app")) {
        const key = new Headers(init?.headers).get("Idempotency-Key");
        calls.push({body: JSON.parse(String(init?.body)), key});
        if (calls.length === 1) prepared.idempotency_key = key!;
        return Response.json({import: {instance: app}});
      }
      return Response.json({bundle: {validation_status:"ready", derivation_refs: [prepared.derivation_ref],
        portable_routes: [{derivation_ref: prepared.derivation_ref, realization:"oci_service_group"}],
        required_bindings:[{id:"secret", protocol:"ato.secret@1"}]}});
    }));
    const result = await addStoppedPortableApplication(new File([bytes],"mail.capsule"), vi.fn(),
      new AbortController().signal, async () => ({secret:"initial-only"}), placement, vi.fn());
    expect(result.instance_id).toBe(app.instance_id);
    expect(calls).toHaveLength(1);
    const stored = await readPreparedImport(app.instance_id);
    await launchPreparedApplication(stored!);
    expect(calls[0].body).toEqual({start:false, derivation_ref:prepared.derivation_ref, placement, bindings:{secret:"initial-only"}});
    expect(calls[1].body).toEqual({start:true, derivation_ref:prepared.derivation_ref, placement, accepted_session_surfaces:PWA_ACCEPTED_SESSION_SURFACES});
    expect(calls[0].key).toBeTruthy();
    expect(calls[1].key).toBe(calls[0].key);
  });

  it("uploads the original bytes and waits for a hosted receipt proving the same K", async () => {
    const original = new TextEncoder().encode(
      '{"index":{"profile":"ato.portable-application/1","version":3}}',
    );
    const requests: Array<{ url: string; init?: RequestInit }> = [];
    const receipt = {
      schema: "ato.contract-verification-receipt/1" as const,
      bundle_sha256: digestOf(original),
      contract_ref:
        "sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
      derivation_ref:
        "sha256:cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc",
      target: { kind: "ato-run-hosted" as const },
      observations: [{ id: "app-proof", outcome: "satisfied" as const }],
      fully_satisfied: true,
    };
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        requests.push({ url, init });
        if (url.endsWith("/prepare")) {
          return Response.json({
            bundle_id: "bnd_portable",
            upload_url:
              "https://staging.api.ato.run/v1/capsule-bundles/bnd_portable/content",
            upload_direct: false,
            upload_required: true,
            upload_headers: {
              "content-type": "application/vnd.ato.capsule",
            },
            validation_status: "uploading",
          });
        }
        if (init?.method === "PUT") {
          return Response.json({ validation_status: "validating" });
        }
        if (url.endsWith("/bnd_portable") && !init?.method) {
          return Response.json({
            bundle: {
              validation_status: "ready",
              rejection_code: null,
              derivation_refs: [
                `sha256:${"a".repeat(64)}`,
                receipt.derivation_ref,
              ],
              static_derivation_ref: receipt.derivation_ref,
              portable_routes: [
                {
                  derivation_ref: receipt.derivation_ref,
                  realization: "static_web",
                },
              ],
            },
          });
        }
        if (
          url.endsWith("/bnd_portable/import-app") &&
          init?.method === "POST"
        ) {
          return Response.json(
            {
              import_request: {
                request_id: "pir_portable",
                status: "preparing",
              },
            },
            { status: 202 },
          );
        }
        if (url.includes("/bnd_portable/import-app?")) {
          return Response.json({
            import: {
              bundle_id: "bnd_portable",
              bundle_sha256: receipt.bundle_sha256,
              root_contract_ref: receipt.contract_ref,
              application_ref:
                "sha256:dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd",
              selected_derivation_ref: receipt.derivation_ref,
              run_id: null,
              lease_id: null,
              verification_status: "verified",
              verification_receipt: receipt,
              surface: { status: "ready", run_id: null, lease_id: null },
              instance: app,
            },
          });
        }
        return Response.json({ error: "unexpected" }, { status: 500 });
      }),
    );

    const progress = vi.fn();
    const file = new File([original], "proof.capsule", {
      type: "application/vnd.ato.capsule",
    });
    const result = await importPortableApplication(
      file,
      progress,
      new AbortController().signal,
    );

    expect(result).toEqual({
      app: { ...app, public_try_expires_at: null },
      receipt,
      instanceSnapshotRef: null,
      expiresAt: null,
    });
    const upload = requests.find((request) => request.init?.method === "PUT");
    expect(upload).toBeDefined();
    expect(upload!.init!.body).toBe(file);
    const prepare = requests.find((request) =>
      request.url.endsWith("/prepare"),
    );
    expect(JSON.parse(String(prepare?.init?.body))).toMatchObject({
      format_version: 3,
      profile: "ato.portable-application/1",
      allow_direct_upload: false,
    });
    const importRequest = requests.find(
      (request) =>
        request.url.endsWith("/bnd_portable/import-app") &&
        request.init?.method === "POST",
    );
    expect(JSON.parse(String(importRequest?.init?.body))).toEqual({
      derivation_ref: receipt.derivation_ref,
      accepted_session_surfaces: PWA_ACCEPTED_SESSION_SURFACES,
    });
    const importKey = new Headers(importRequest?.init?.headers).get(
      "Idempotency-Key",
    );
    expect(importKey).toMatch(/^portable-import:/);
    const importPoll = requests.find((request) =>
      request.url.includes("/bnd_portable/import-app?"),
    );
    expect(new Headers(importPoll?.init?.headers).get("Idempotency-Key")).toBe(
      importKey,
    );
    expect(progress).toHaveBeenCalledWith(
      "finishing",
      "Opening app…",
    );
    expect(progress).toHaveBeenLastCalledWith("building", "Preparing your app…");
  });

  it("keeps the explicitly selected process derivation through import", async () => {
    const original = new TextEncoder().encode(
      '{"index":{"profile":"ato.portable-application/1","version":3}}',
    );
    const digest = digestOf(original);
    const derivation = `sha256:${"d".repeat(64)}`;
    const contract = `sha256:${"e".repeat(64)}`;
    const requests: Array<{ url: string; init?: RequestInit }> = [];
    let prepareCount = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        requests.push({ url, init });
        if (url.endsWith("/prepare")) {
          prepareCount += 1;
          if (prepareCount === 1) {
            return Response.json({
              bundle_id: "bnd_failed_validator",
              upload_url: null,
              upload_direct: false,
              upload_required: false,
              upload_headers: {},
              validation_status: "rejected",
            });
          }
          return Response.json({
            bundle_id: "bnd_dynamic",
            upload_url: null,
            upload_direct: false,
            upload_required: false,
            upload_headers: {},
            validation_status: "ready",
          });
        }
        if (url.endsWith("/bnd_failed_validator") && !init?.method) {
          return Response.json({
            bundle: { rejection_code: "validator_failed" },
          });
        }
        if (url.endsWith("/bnd_dynamic") && !init?.method) {
          return Response.json({
            bundle: {
              validation_status: "ready",
              rejection_code: null,
              derivation_refs: [derivation],
              static_derivation_ref: null,
              portable_routes: [
                { derivation_ref: derivation, realization: "process" },
              ],
              required_bindings: [{ id: "service", schema: "ato.http-api@1" }],
            },
          });
        }
        if (url.endsWith("/bnd_dynamic/import-app")) {
          return Response.json({
            import: {
              bundle_id: "bnd_dynamic",
              bundle_sha256: digest,
              root_contract_ref: contract,
              application_ref: `sha256:${"f".repeat(64)}`,
              selected_derivation_ref: derivation,
              run_id: "run_dynamic",
              lease_id: "lease_dynamic",
              verification_status: "verified",
              verification_receipt: {
                schema: "ato.contract-verification-receipt/1",
                bundle_sha256: digest,
                contract_ref: contract,
                derivation_ref: derivation,
                target: { kind: "ato-run-hosted" },
                observations: [{ id: "datasette-root", outcome: "satisfied" }],
                fully_satisfied: true,
                execution: {
                  realization: "process",
                  run_id: "run_dynamic",
                  lease_id: "lease_dynamic",
                  attempt_id: "job_dynamic",
                },
              },
              surface: {
                status: "ready",
                run_id: "run_dynamic",
                lease_id: "lease_dynamic",
              },
              instance: app,
            },
          });
        }
        return Response.json({ error: "unexpected" }, { status: 500 });
      }),
    );

    const resolveBindings = vi
      .fn()
      .mockResolvedValue({ service: "recipient-only-secret" });
    const result = await importPortableApplication(
      new File([original], "datasette.capsule"),
      vi.fn(),
      new AbortController().signal,
      "process",
      resolveBindings,
    );

    expect(result.receipt.derivation_ref).toBe(derivation);
    expect(resolveBindings).toHaveBeenCalledWith(
      [{ id: "service", schema: "ato.http-api@1" }],
      expect.any(AbortSignal),
    );
    const importRequest = requests.find(
      (request) =>
        request.init?.method === "POST" && request.url.endsWith("/import-app"),
    );
    expect(JSON.parse(String(importRequest?.init?.body))).toEqual({
      derivation_ref: derivation,
      accepted_session_surfaces: PWA_ACCEPTED_SESSION_SURFACES,
      bindings: { service: "recipient-only-secret" },
    });
    const prepareRequests = requests.filter((request) =>
      request.url.endsWith("/prepare"),
    );
    expect(prepareRequests).toHaveLength(2);
    expect(
      new Headers(prepareRequests[0]?.init?.headers).get("Idempotency-Key"),
    ).toBe(digest);
    expect(
      new Headers(prepareRequests[1]?.init?.headers).get("Idempotency-Key"),
    ).toMatch(new RegExp(`^${digest}:validator-retry:`));
  });

  it("selects the OCI service group route and remembers its realization", async () => {
    const original = new TextEncoder().encode(
      '{"index":{"profile":"ato.portable-application/1","version":3}}',
    );
    const digest = digestOf(original);
    const group = `sha256:${"a".repeat(64)}`;
    const single = `sha256:${"b".repeat(64)}`;
    const contract = `sha256:${"c".repeat(64)}`;
    const requests: Array<{ url: string; init?: RequestInit }> = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        requests.push({ url, init });
        if (url.endsWith("/prepare")) {
          return Response.json({
            bundle_id: "bnd_group",
            upload_url: null,
            upload_direct: false,
            upload_required: false,
            upload_headers: {},
            validation_status: "ready",
          });
        }
        if (url.endsWith("/bnd_group") && !init?.method) {
          return Response.json({
            bundle: {
              validation_status: "ready",
              rejection_code: null,
              derivation_refs: [group, single],
              static_derivation_ref: null,
              portable_routes: [
                { derivation_ref: single, realization: "oci" },
                { derivation_ref: group, realization: "oci_service_group" },
              ],
              required_bindings: [],
            },
          });
        }
        if (url.endsWith("/bnd_group/import-app")) {
          return Response.json({
            import: {
              bundle_id: "bnd_group",
              bundle_sha256: digest,
              root_contract_ref: contract,
              application_ref: `sha256:${"d".repeat(64)}`,
              selected_derivation_ref: group,
              run_id: "run_group",
              lease_id: "lease_group",
              verification_status: "verified",
              verification_receipt: {
                schema: "ato.contract-verification-receipt/1",
                bundle_sha256: digest,
                contract_ref: contract,
                derivation_ref: group,
                target: { kind: "ato-run-hosted" },
                observations: [{ id: "surface-ready", outcome: "satisfied" }],
                fully_satisfied: true,
                execution: {
                  realization: "oci_service_group",
                  run_id: "run_group",
                  lease_id: "lease_group",
                  attempt_id: "job_group",
                },
              },
              surface: {
                status: "ready",
                run_id: "run_group",
                lease_id: "lease_group",
              },
              instance: app,
            },
          });
        }
        return Response.json({ error: "unexpected" }, { status: 500 });
      }),
    );

    const result = await importPortableApplication(
      new File([original], "group.capsule"),
      vi.fn(),
      new AbortController().signal,
      "oci_service_group",
    );

    expect(result.receipt.derivation_ref).toBe(group);
    const importRequest = requests.find(
      (request) =>
        request.init?.method === "POST" && request.url.endsWith("/import-app"),
    );
    expect(JSON.parse(String(importRequest?.init?.body))).toMatchObject({
      derivation_ref: group,
    });
    rememberPortableApplicationVerification(
      app.instance_id,
      "group.capsule",
      result.receipt,
    );
    expect(portableApplicationVerificationFor(app.instance_id)).toMatchObject({
      realization: "OCI service group",
      derivation_ref: group,
    });
  });

  it("waits on operator egress setup and retries the same import without prompting for it as a secret", async () => {
    vi.useFakeTimers();
    try {
      const original = new TextEncoder().encode(
        '{"index":{"profile":"ato.portable-application/1","version":3}}',
      );
      const digest = digestOf(original);
      const derivation = `sha256:${"a".repeat(64)}`;
      const contract = `sha256:${"b".repeat(64)}`;
      const requests: Array<{ url: string; init?: RequestInit }> = [];
      let importAttempts = 0;
      vi.stubGlobal(
        "fetch",
        vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
          const url = String(input);
          requests.push({ url, init });
          if (url.endsWith("/prepare")) {
            return Response.json({
              bundle_id: "bnd_egress",
              upload_url: null,
              upload_direct: false,
              upload_required: false,
              upload_headers: {},
              validation_status: "ready",
            });
          }
          if (url.endsWith("/bnd_egress") && !init?.method) {
            return Response.json({
              bundle: {
                validation_status: "ready",
                rejection_code: null,
                derivation_refs: [derivation],
                portable_routes: [
                  {
                    derivation_ref: derivation,
                    realization: "oci_service_group",
                  },
                ],
                required_bindings: [
                  {
                    id: "smtp_egress",
                    protocol: "ato.tcp-egress@1",
                    required: true,
                    environment: "ATO_BINDING_SMTP_EGRESS",
                  },
                  {
                    id: "password",
                    protocol: "ato.binding.secret@1",
                    required: true,
                    environment: "PASSWORD",
                  },
                ],
              },
            });
          }
          if (
            url.endsWith("/bnd_egress/import-app") &&
            init?.method === "POST"
          ) {
            importAttempts += 1;
            if (importAttempts === 1) {
              return Response.json({
                import: {
                  bundle_id: "bnd_egress",
                  bundle_sha256: digest,
                  root_contract_ref: contract,
                  application_ref: `sha256:${"c".repeat(64)}`,
                  selected_derivation_ref: derivation,
                  run_id: null,
                  lease_id: null,
                  setup_required: { code: "tcp_egress_grant_required" },
                  verification_status: "pending",
                  verification_receipt: null,
                  surface: { status: "ready", run_id: null, lease_id: null },
                  instance: app,
                },
              });
            }
            return Response.json({
              import: {
                bundle_id: "bnd_egress",
                bundle_sha256: digest,
                root_contract_ref: contract,
                application_ref: `sha256:${"c".repeat(64)}`,
                selected_derivation_ref: derivation,
                run_id: "run_egress",
                lease_id: "lease_egress",
                setup_required: null,
                verification_status: "verified",
                verification_receipt: {
                  schema: "ato.contract-verification-receipt/1",
                  bundle_sha256: digest,
                  contract_ref: contract,
                  derivation_ref: derivation,
                  target: { kind: "ato-run-hosted" },
                  observations: [{ id: "surface", outcome: "satisfied" }],
                  fully_satisfied: true,
                  execution: {
                    realization: "oci_service_group",
                    run_id: "run_egress",
                    lease_id: "lease_egress",
                  },
                },
                surface: {
                  status: "ready",
                  run_id: "run_egress",
                  lease_id: "lease_egress",
                },
                instance: app,
              },
            });
          }
          return Response.json({ error: "unexpected" }, { status: 500 });
        }),
      );
      const resolveBindings = vi.fn().mockResolvedValue({ password: "secret" });
      const progress = vi.fn();
      const pending = importPortableApplication(
        new File([original], "egress.capsule"),
        progress,
        new AbortController().signal,
        "oci_service_group",
        resolveBindings,
      );
      await vi.runAllTimersAsync();
      const result = await pending;

      expect(result.receipt.derivation_ref).toBe(derivation);
      expect(resolveBindings).toHaveBeenCalledWith(
        [
          {
            id: "password",
            protocol: "ato.binding.secret@1",
            required: true,
            environment: "PASSWORD",
          },
        ],
        expect.any(AbortSignal),
      );
      const imports = requests.filter(
        (request) =>
          request.url.endsWith("/bnd_egress/import-app") &&
          request.init?.method === "POST",
      );
      expect(imports).toHaveLength(2);
      expect(new Headers(imports[1].init?.headers).get("Idempotency-Key")).toBe(
        new Headers(imports[0].init?.headers).get("Idempotency-Key"),
      );
      expect(imports.map((request) => request.init?.body)).toEqual([
        imports[0].init?.body,
        imports[0].init?.body,
      ]);
      expect(progress).toHaveBeenCalledWith(
        "finishing",
        "Waiting for network access approval…",
      );
    } finally {
      vi.useRealTimers();
    }
  });

  it("requires an exact choice when one realization has multiple derivations", async () => {
    const original = new TextEncoder().encode(
      '{"index":{"profile":"ato.portable-application/1","version":3}}',
    );
    const digest = digestOf(original);
    const first = `sha256:${"1".repeat(64)}`;
    const second = `sha256:${"2".repeat(64)}`;
    const contract = `sha256:${"3".repeat(64)}`;
    const requests: Array<{ url: string; init?: RequestInit }> = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        requests.push({ url, init });
        if (url.endsWith("/prepare")) {
          return Response.json({
            bundle_id: "bnd_multiple_process",
            upload_url: null,
            upload_direct: false,
            upload_required: false,
            upload_headers: {},
            validation_status: "ready",
          });
        }
        if (url.endsWith("/bnd_multiple_process") && !init?.method) {
          return Response.json({
            bundle: {
              validation_status: "ready",
              rejection_code: null,
              derivation_refs: [first, second],
              static_derivation_ref: null,
              portable_routes: [
                {
                  derivation_ref: first,
                  realization: "process",
                  runtimes: { python: "3.12" },
                },
                {
                  derivation_ref: second,
                  realization: "process",
                  runtimes: { python: "3.13" },
                },
              ],
            },
          });
        }
        if (
          url.endsWith("/bnd_multiple_process/import-app") &&
          init?.method === "POST"
        ) {
          return Response.json({
            import: {
              bundle_id: "bnd_multiple_process",
              bundle_sha256: digest,
              root_contract_ref: contract,
              application_ref: `sha256:${"4".repeat(64)}`,
              selected_derivation_ref: second,
              run_id: "run_multiple_process",
              lease_id: "lease_multiple_process",
              verification_status: "verified",
              verification_receipt: {
                schema: "ato.contract-verification-receipt/1",
                bundle_sha256: digest,
                contract_ref: contract,
                derivation_ref: second,
                target: { kind: "ato-run-hosted" },
                observations: [{ id: "root", outcome: "satisfied" }],
                fully_satisfied: true,
                execution: {
                  realization: "process",
                  run_id: "run_multiple_process",
                  lease_id: "lease_multiple_process",
                },
              },
              surface: {
                status: "ready",
                run_id: "run_multiple_process",
                lease_id: "lease_multiple_process",
              },
              instance: app,
            },
          });
        }
        return Response.json({ error: "unexpected" }, { status: 500 });
      }),
    );
    const resolveDerivation = vi.fn().mockResolvedValue(second);

    const result = await importPortableApplication(
      new File([original], "multiple.capsule"),
      vi.fn(),
      new AbortController().signal,
      "process",
      undefined,
      { kind: "managed" },
      resolveDerivation,
    );

    expect(result.receipt.derivation_ref).toBe(second);
    expect(resolveDerivation).toHaveBeenCalledWith(
      [
        {
          derivation_ref: first,
          realization: "process",
          runtimes: { python: "3.12" },
        },
        {
          derivation_ref: second,
          realization: "process",
          runtimes: { python: "3.13" },
        },
      ],
      expect.any(AbortSignal),
    );
    const imported = requests.find(
      (request) =>
        request.init?.method === "POST" && request.url.endsWith("/import-app"),
    );
    expect(JSON.parse(String(imported?.init?.body))).toEqual({
      derivation_ref: second,
      accepted_session_surfaces: PWA_ACCEPTED_SESSION_SURFACES,
    });
  });

  it.each([200, 412])("detects v4 and completes a create-only direct upload (PUT %s)", async (putStatus) => {
    const header = new TextEncoder().encode(
      '{"index":{"profile":"ato.portable-application/2","version":4}}',
    );
    const original = new Uint8Array(32 * 1024 * 1024 + header.length + 1);
    original.set(header);
    const file = new File([original], "datasette-offline.capsule");
    const digest = digestOf(original);
    const derivation = `sha256:${"d".repeat(64)}`;
    const contract = `sha256:${"e".repeat(64)}`;
    const snapshotRef = `sha256:${"9".repeat(64)}`;
    const requests: Array<{ url: string; init?: RequestInit }> = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        requests.push({ url, init });
        if (url.endsWith("/prepare")) {
          return Response.json({
            bundle_id: "bnd_v4",
            upload_url: "https://r2.example.test/quarantine/bnd_v4.capsule",
            upload_direct: true,
            upload_required: true,
            upload_headers: { "content-type": "application/vnd.ato.capsule", "if-none-match": "*" },
          });
        }
        if (url.startsWith("https://r2.example.test/")) {
          return new Response(null, { status: putStatus });
        }
        if (url.endsWith("/bnd_v4/complete")) {
          return Response.json({ validation_status: "validating" });
        }
        if (url.endsWith("/bnd_v4") && !init?.method) {
          return Response.json({
            bundle: {
              validation_status: "ready",
              derivation_refs: [derivation],
              portable_routes: [
                { derivation_ref: derivation, realization: "oci" },
              ],
            },
          });
        }
        if (url.endsWith("/bnd_v4/import-app")) {
          return Response.json({
            import: {
              bundle_id: "bnd_v4",
              bundle_sha256: digest,
              root_contract_ref: contract,
              application_ref: `sha256:${"f".repeat(64)}`,
              selected_derivation_ref: derivation,
              placement: {
                kind: "user_runner",
                runner_id: "runner-datasette-oci",
              },
              run_id: "run_v4",
              lease_id: "lease_v4",
              instance_snapshot_ref: snapshotRef,
              snapshot_restored_at: "2026-09-17T00:00:00Z",
              verification_status: "verified",
              verification_receipt: {
                schema: "ato.contract-verification-receipt/1",
                bundle_sha256: digest,
                contract_ref: contract,
                derivation_ref: derivation,
                target: { kind: "ato-run-hosted" },
                observations: [
                  { id: "datasette-root", outcome: "satisfied" },
                  { id: "instance-snapshot", outcome: "satisfied" },
                ],
                fully_satisfied: true,
                execution: {
                  realization: "oci",
                  run_id: "run_v4",
                  lease_id: "lease_v4",
                  attempt_id: "job_v4",
                },
              },
              surface: {
                status: "ready",
                run_id: "run_v4",
                lease_id: "lease_v4",
              },
              instance: app,
            },
          });
        }
        return Response.json({ error: "unexpected" }, { status: 500 });
      }),
    );

    const result = await importPortableApplication(
      file,
      vi.fn(),
      new AbortController().signal,
      "oci",
      undefined,
      { kind: "user_runner", runner_id: "runner-datasette-oci" },
    );
    expect(result.receipt.derivation_ref).toBe(derivation);
    expect(result.instanceSnapshotRef).toBe(snapshotRef);
    const importRequest = requests.find(
      (request) =>
        request.init?.method === "POST" && request.url.endsWith("/import-app"),
    );
    expect(JSON.parse(String(importRequest?.init?.body))).toEqual({
      derivation_ref: derivation,
      accepted_session_surfaces: PWA_ACCEPTED_SESSION_SURFACES,
      placement: {
        kind: "user_runner",
        runner_id: "runner-datasette-oci",
      },
    });
    const prepared = requests.find((request) =>
      request.url.endsWith("/prepare"),
    );
    expect(JSON.parse(String(prepared?.init?.body))).toMatchObject({
      format_version: 4,
      profile: "ato.portable-application/2",
      allow_direct_upload: true,
    });
    expect(
      requests.find((request) =>
        request.url.startsWith("https://r2.example.test/"),
      )?.init?.body,
    ).toBe(file);
    const upload = requests.find((request) => request.url.startsWith("https://r2.example.test/"));
    expect(new Headers(upload?.init?.headers).get("if-none-match")).toBe("*");
    expect(
      requests.some((request) => request.url.endsWith("/bnd_v4/complete")),
    ).toBe(true);
  });

  it.each([
    {
      condition: "*",
      completeStatus: 409,
      expected: "bundle_integrity_mismatch",
      completes: 1,
    },
    {
      condition: null,
      completeStatus: 200,
      expected: "http_412",
      completes: 0,
    },
  ])(
    "rejects a failed create-only retry when verification cannot start: $expected",
    async ({ condition, completeStatus, expected, completes }) => {
      const bytes = new TextEncoder().encode(
        '{"index":{"profile":"ato.portable-application/2","version":4}}',
      );
      const file = new File([bytes], "candidate.capsule");
      const urls: string[] = [];
      vi.stubGlobal(
        "fetch",
        vi.fn(async (input: RequestInfo | URL) => {
          const url = String(input);
          urls.push(url);
          if (url.endsWith("/prepare"))
            return Response.json({
              bundle_id: "bnd_retry",
              upload_url: "https://r2.example.test/fixture",
              upload_direct: true,
              upload_required: true,
              validation_status: "uploading",
              upload_headers: {
                "content-type": "application/vnd.ato.capsule",
                ...(condition ? { "if-none-match": condition } : {}),
              },
            });
          if (url.startsWith("https://r2.example.test/"))
            return new Response(null, { status: 412 });
          if (url.endsWith("/bnd_retry/complete"))
            return Response.json(
              { error: "bundle_integrity_mismatch" },
              { status: completeStatus },
            );
          return Response.json({ error: "unexpected" }, { status: 500 });
        }),
      );
      await expect(
        importPortableApplication(file, vi.fn(), new AbortController().signal),
      ).rejects.toMatchObject({ code: expected });
      expect(
        urls.filter((url) => url.endsWith("/bnd_retry/complete")),
      ).toHaveLength(completes);
      expect(urls.some((url) => url.endsWith("/import-app"))).toBe(false);
    },
  );

  it("does not import a create-only retry when the validator rejects its bytes", async () => {
    const bytes = new TextEncoder().encode(
      '{"index":{"profile":"ato.portable-application/2","version":4}}',
    );
    const file = new File([bytes], "candidate.capsule");
    const urls: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        urls.push(url);
        if (url.endsWith("/prepare"))
          return Response.json({
            bundle_id: "bnd_retry",
            upload_url: "https://r2.example.test/fixture",
            upload_direct: true,
            upload_required: true,
            validation_status: "uploading",
            upload_headers: {
              "content-type": "application/vnd.ato.capsule",
              "if-none-match": "*",
            },
          });
        if (url.startsWith("https://r2.example.test/"))
          return new Response(null, { status: 412 });
        if (url.endsWith("/bnd_retry/complete"))
          return Response.json({ validation_status: "validating" });
        if (url.endsWith("/bnd_retry"))
          return Response.json({
            bundle: {
              validation_status: "rejected",
              rejection_code: "hash_mismatch",
            },
          });
        return Response.json({ error: "unexpected" }, { status: 500 });
      }),
    );
    await expect(
      importPortableApplication(file, vi.fn(), new AbortController().signal),
    ).rejects.toMatchObject({ code: "hash_mismatch" });
    expect(urls.some((url) => url.endsWith("/bnd_retry/complete"))).toBe(true);
    expect(urls.some((url) => url.endsWith("/import-app"))).toBe(false);
  });

  it("carries only the verified receipt summary to the Ready page", () => {
    const receipt = {
      schema: "ato.contract-verification-receipt/1" as const,
      bundle_sha256: `sha256:${"a".repeat(64)}`,
      contract_ref: `sha256:${"b".repeat(64)}`,
      derivation_ref: `sha256:${"c".repeat(64)}`,
      target: { kind: "ato-run-hosted" as const },
      observations: [{ id: "proof", outcome: "satisfied" as const }],
      fully_satisfied: true,
    };
    rememberPortableApplicationVerification(
      "cinst_portable",
      "interop-static.capsule",
      receipt,
      `sha256:${"d".repeat(64)}`,
    );
    expect(portableApplicationVerificationFor("cinst_portable")).toEqual({
      kind: "ato-app-file",
      file_name: "interop-static.capsule",
      bundle_sha256: receipt.bundle_sha256,
      contract_ref: receipt.contract_ref,
      realization: "Static Web",
      derivation_ref: receipt.derivation_ref,
      verified: true,
      surface_status: "ready",
      instance_snapshot_ref: `sha256:${"d".repeat(64)}`,
      saved_data_status: "restored",
    });
  });
  it.each([false, true])(
    "recovers the same Try after a lost POST (anonymous=%s)",
    async (publicGuest) => {
      const digest = `sha256:${"a".repeat(64)}`;
      const requests: Array<{
        url: string;
        key: string | null;
        method: string;
      }> = [];
      const fetchMock = vi.fn(
        async (input: RequestInfo | URL, init?: RequestInit) => {
          const url = String(input);
          requests.push({
            url,
            key: new Headers(init?.headers).get("Idempotency-Key"),
            method: init?.method ?? "GET",
          });
          if (url.includes("/identity?")) return Response.json({ ready: true });
          if (!url.endsWith("/reconcile")) throw new TypeError("Response lost");
          return Response.json({
            import: {
              instance: {
                ...app,
                ...(publicGuest
                  ? {
                      public_guest_try: {
                        bundle_id: "bundle",
                        derivation_ref: digest,
                      },
                    }
                  : {}),
              },
              expires_at: "2026-10-06T00:03:00Z",
            },
          });
        },
      );
      vi.stubGlobal("fetch", fetchMock);
      let recover!: () => Promise<PortableImportRecovery>;
      await expect(
        importDiscoverPortableApplication(
          {
            bundle_id: "bundle",
            bundle_sha256: digest,
            contract_ref: digest,
            derivation_ref: digest,
            file_name: "try.capsule",
          },
          () => {},
          new AbortController().signal,
          {
            publicTry: true,
            publicGuest,
            onPending: (lookup) => {
              recover = lookup;
            },
          },
        ),
      ).rejects.toThrow("Response lost");
      expect(await recover()).toMatchObject({
        status: "allocated",
        app: {
          instance_id: app.instance_id,
          public_try_expires_at: "2026-10-06T00:03:00Z",
        },
      });
      expect(requests.map((request) => request.method)).toEqual(
        publicGuest ? ["GET", "POST", "POST"] : ["POST", "POST"],
      );
      if (publicGuest) {
        expect(requests[0].url).toContain("/public-try/identity?");
        expect((await recover()).status).toBe("allocated");
      }
      const allocationRequests = requests.filter(
        (request) => request.method === "POST",
      );
      expect(allocationRequests[1].key).toBe(allocationRequests[0].key);
      expect(new URL(allocationRequests[1].url, location.origin).pathname).toBe(
        `/v1/capsule-bundles/bundle/${publicGuest ? "public-try" : "import-app"}/reconcile`,
      );
      expect(window.sessionStorage.length).toBe(0);
    },
  );
  it("unblocks only on an explicit completed no-allocation receipt", async () => {
    const digest = `sha256:${"a".repeat(64)}`;
    const fetchMock = vi
      .fn()
      .mockRejectedValueOnce(new TypeError("Response lost"));
    vi.stubGlobal("fetch", fetchMock);
    let recover!: () => Promise<PortableImportRecovery>;
    await expect(
      importDiscoverPortableApplication(
        {
          bundle_id: "bundle",
          bundle_sha256: digest,
          contract_ref: digest,
          derivation_ref: digest,
          file_name: "try.capsule",
        },
        () => {},
        new AbortController().signal,
        {
          publicTry: true,
          onPending: (lookup) => {
            recover = lookup;
          },
        },
      ),
    ).rejects.toThrow("Response lost");
    fetchMock.mockResolvedValueOnce(
      Response.json({ error: "not_found" }, { status: 404 }),
    );
    await expect(recover()).rejects.toMatchObject({ status: 404 });
    for (const receipt of [
      { status: "preparing" },
      { status: "failed", allocation: "none", processing_finished: false },
      { status: "failed", processing_finished: true },
    ]) {
      fetchMock.mockResolvedValueOnce(
        Response.json({ import_request: receipt }),
      );
      expect(await recover()).toEqual({ status: "pending" });
    }
    fetchMock.mockResolvedValueOnce(
      Response.json({
        import_request: {
          status: "failed",
          allocation: "none",
          processing_finished: true,
          failure_code: "creation_failed",
        },
      }),
    );
    expect(await recover()).toEqual({
      status: "unallocated",
      failureCode: "creation_failed",
    });
    const keys = fetchMock.mock.calls.map((call) =>
      new Headers(call[1].headers).get("Idempotency-Key"),
    );
    expect(new Set(keys).size).toBe(1);
    expect(
      fetchMock.mock.calls
        .slice(1)
        .every((call) => String(call[0]).endsWith("/reconcile")),
    ).toBe(true);
  });
});


describe("explicit GPU account selection", () => {
  const digest=`sha256:${"a".repeat(64)}`;
  const target={bundle_id:"bnd_gpu",bundle_sha256:digest,contract_ref:digest,derivation_ref:digest,file_name:"gpu.capsule",requires_gpu:true};
  it("does not import a Discover GPU app until an account is chosen", async () => {
    const fetcher=vi.fn(); vi.stubGlobal("fetch",fetcher);
    await expect(importDiscoverPortableApplication(target,()=>{},new AbortController().signal)).rejects.toMatchObject({code:"gpu_account_selection_required"});
    expect(fetcher).not.toHaveBeenCalled();
    await expect(importDiscoverPortableApplication(target,()=>{},new AbortController().signal,{resolveGpuPlacement:async()=>{throw new DOMException("Cancelled","AbortError");}})).rejects.toMatchObject({name:"AbortError"});
    expect(fetcher).not.toHaveBeenCalled();
  });
  it.each(["operator","owner"] as const)("sends the explicit %s account on the common hosted import", async account => {
    const fetcher=vi.fn(async()=>Response.json({error:"stop_before_allocation"},{status:422}));vi.stubGlobal("fetch",fetcher);
    await expect(importDiscoverPortableApplication(target,()=>{},new AbortController().signal,{resolveGpuPlacement:async()=>({kind:"managed",compute_account:account})})).rejects.toMatchObject({code:"stop_before_allocation"});
    const init=(fetcher.mock.calls as unknown as [unknown,RequestInit][])[0][1];
    expect(JSON.parse(String(init.body)).placement).toEqual({kind:"managed",compute_account:account});
  });
  it("requires the same explicit selection for signed-in Discover Open", async () => {
    const fetcher=vi.fn(async()=>Response.json({error:"stop_before_allocation"},{status:422}));vi.stubGlobal("fetch",fetcher);
    await expect(importDiscoverPortableApplication(target,()=>{},new AbortController().signal,{publicTry:true})).rejects.toMatchObject({code:"gpu_account_selection_required"});
    expect(fetcher).not.toHaveBeenCalled();
    await expect(importDiscoverPortableApplication(target,()=>{},new AbortController().signal,{publicTry:true,resolveGpuPlacement:async()=>({kind:"managed",compute_account:"operator"})})).rejects.toMatchObject({code:"stop_before_allocation"});
    expect(JSON.parse(String((fetcher.mock.calls as unknown as [unknown,RequestInit][])[0][1].body))).toMatchObject({placement:{kind:"managed",compute_account:"operator"},session:{kind:"public_try"}});
  });
  it("keeps anonymous GPU Try closed without calling the chooser or import", async () => {
    const fetcher=vi.fn();vi.stubGlobal("fetch",fetcher);const choose=vi.fn();
    await expect(importDiscoverPortableApplication(target,()=>{},new AbortController().signal,{publicTry:true,publicGuest:true,resolveGpuPlacement:choose})).rejects.toMatchObject({code:"discover_public_try_unavailable"});
    expect(fetcher).not.toHaveBeenCalled();expect(choose).not.toHaveBeenCalled();
  });
  it("retries a provisioning import with identical account, identity and request key", async () => {
    vi.useFakeTimers();
    try {
      const receipt={schema:"ato.contract-verification-receipt/1",bundle_sha256:digest,contract_ref:digest,derivation_ref:digest,target:{kind:"ato-run-hosted"},observations:[],fully_satisfied:true};
      const base={instance:app,bundle_sha256:digest,root_contract_ref:digest,selected_derivation_ref:digest,placement:{kind:"managed",compute_account:"operator"},run_id:"r",lease_id:"l",public_trial_limit_seconds:300,expires_at:new Date(Date.now()+600_000).toISOString()};
      const fetcher=vi.fn().mockResolvedValueOnce(Response.json({import:{...base,run_id:null,lease_id:null,verification_status:"pending",setup_required:{code:"runner_provisioning"}}})).mockResolvedValueOnce(Response.json({import:{...base,verification_status:"verified",verification_receipt:receipt,surface:{status:"ready",run_id:"r",lease_id:"l"}}}));
      vi.stubGlobal("fetch",fetcher);
      const result=importDiscoverPortableApplication(target,()=>{},new AbortController().signal,{publicTry:true,resolveGpuPlacement:async()=>({kind:"managed",compute_account:"operator"})});
      await vi.advanceTimersByTimeAsync(2_100);
      await expect(result).resolves.toMatchObject({app:{instance_id:app.instance_id}});
      const [a,b]=fetcher.mock.calls as unknown as [string,RequestInit][];
      expect(a[0]).toBe(b[0]);expect(a[1].body).toBe(b[1].body);
      expect(new Headers(a[1].headers).get("Idempotency-Key")).toBe(new Headers(b[1].headers).get("Idempotency-Key"));
      expect(b[1].method).toBe("POST");
    } finally { vi.useRealTimers(); }
  });
  it("connects the exact accepted Formation bundle to the common import with a stable job intent", async () => {
    const result={formation_kind:"portable_v2",schema_profile:"ato.portable-application/1",contract_ref:digest,derivation_ref:digest,portable_bundle_sha256:digest,portable_bundle_artifact_ref:"bnd_gpu",fully_satisfied:true};
    const requests:Array<{url:string;init?:RequestInit}>=[];
    vi.stubGlobal("fetch",vi.fn(async(url:RequestInfo|URL,init?:RequestInit)=>{
      requests.push({url:String(url),init});
      return init?.method==="POST" ? Response.json({error:"stop_before_allocation"},{status:422}) : Response.json({bundle:{validation_status:"ready",portable_routes:[{derivation_ref:digest,requires_gpu:true}]}});
    }));
    await expect(importFormationPortableApplication(result,"job_123",()=>{},new AbortController().signal,async()=>({kind:"managed",compute_account:"operator"}))).rejects.toMatchObject({code:"stop_before_allocation"});
    expect(requests[1].url).toContain("/bnd_gpu/import-app");
    expect(new Headers(requests[1].init?.headers).get("Idempotency-Key")).toBe("formation-import:job_123");
    expect(JSON.parse(String(requests[1].init?.body))).toMatchObject({derivation_ref:digest,placement:{kind:"managed",compute_account:"operator"}});
  });
  it("sends the exact private Formation job when importing its Pixel surface", async () => {
    const result={formation_kind:"portable_v2",schema_profile:"ato.portable-application/1",contract_ref:digest,derivation_ref:digest,portable_bundle_sha256:digest,portable_bundle_artifact_ref:"bnd_native",fully_satisfied:true};
    const requests:Array<{url:string;init?:RequestInit}>=[];
    vi.stubGlobal("fetch",vi.fn(async(url:RequestInfo|URL,init?:RequestInit)=>{
      requests.push({url:String(url),init});
      return init?.method==="POST" ? Response.json({error:"stop_before_allocation"},{status:422}) : Response.json({bundle:{validation_status:"ready",portable_routes:[{derivation_ref:digest}]}});
    }));
    await expect(importFormationPortableApplication(result,"fjob_private",()=>{},new AbortController().signal,undefined,true)).rejects.toMatchObject({code:"stop_before_allocation"});
    expect(JSON.parse(String(requests[1].init?.body))).toMatchObject({formation_job_id:"fjob_private",derivation_ref:digest});
  });
  it("does not treat an unverified Formation candidate as a completed result",async()=>{
    const fetcher=vi.fn();vi.stubGlobal("fetch",fetcher);
    await expect(importFormationPortableApplication({formation_kind:"portable_v2",schema_profile:null,contract_ref:digest,derivation_ref:digest,portable_bundle_sha256:digest,portable_bundle_artifact_ref:"bnd_gpu",fully_satisfied:false},"job",()=>{},new AbortController().signal)).rejects.toMatchObject({code:"formation_portable_result_invalid"});
    expect(fetcher).not.toHaveBeenCalled();
  });
});

describe("Capsule route selection", () => {
  const oci = {
    derivation_ref: "sha256:" + "a".repeat(64),
    realization: "oci" as const,
    runtimes: { "oci.platform": "linux/amd64" },
  };
  const python = {
    derivation_ref: "sha256:" + "b".repeat(64),
    realization: "process" as const,
    runtimes: {},
  };

  it("offers every declared derivation for explicit self-hosted placement", () => {
    expect(selectPortableCandidates([oci, python], "all_declared", null)).toEqual({
      candidates: [oci, python],
      availableRealizations: [],
    });
  });

  it("uses the only declared realization when the selector still says Static Web", () => {
    expect(selectPortableCandidates([oci], "static_web", null)).toEqual({
      candidates: [oci],
      availableRealizations: [],
    });
  });

  it("reports the available realizations when several are declared", () => {
    const result = selectPortableCandidates([oci, python], "static_web", null);
    expect(result.candidates).toEqual([]);
    expect(result.availableRealizations).toEqual(["oci", "process"]);
  });


  it("keeps the static derivation fallback for a static-only bundle", () => {
    const staticRef = "sha256:" + "c".repeat(64);
    expect(
      selectPortableCandidates([], "static_web", staticRef).candidates,
    ).toEqual([
      {
        derivation_ref: staticRef,
        realization: "static_web",
        runtimes: {},
      },
    ]);
  });
});

/**
 * The self-hosted Library imports a bundle whose route is decided by the
 * bundle itself: a Static Web route is served by the host (managed placement,
 * no Runner), every other route runs on the Runner the person chose. The
 * client cannot know which one it is until validation selects the Derivation.
 */
describe("placement resolved from the selected route", () => {
  const derivation = `sha256:${"d".repeat(64)}`;
  const contract = `sha256:${"e".repeat(64)}`;
  const bytes = new TextEncoder().encode(
    '{"index":{"profile":"ato.portable-application/1","version":3}}',
  );
  const digest = digestOf(bytes);

  function bundleStatus(realization: "static_web" | "process") {
    return {
      bundle: {
        validation_status: "ready",
        rejection_code: null,
        derivation_refs: [derivation],
        static_derivation_ref:
          realization === "static_web" ? derivation : null,
        portable_routes: [{ derivation_ref: derivation, realization }],
      },
    };
  }

  function importStatus(placement: Record<string, unknown>) {
    return {
      import: {
        bundle_id: "bnd_selfhost",
        bundle_sha256: digest,
        root_contract_ref: contract,
        application_ref: `sha256:${"f".repeat(64)}`,
        selected_derivation_ref: derivation,
        placement,
        run_id: "run_selfhost",
        lease_id: "lease_selfhost",
        instance_snapshot_ref: null,
        snapshot_restored_at: null,
        verification_status: "verified",
        verification_receipt: {
          schema: "ato.contract-verification-receipt/1",
          bundle_sha256: digest,
          contract_ref: contract,
          derivation_ref: derivation,
          target: { kind: "ato-run-hosted" },
          observations: [{ id: "app-proof", outcome: "satisfied" }],
          fully_satisfied: true,
        },
        surface: {
          status: "ready",
          run_id: "run_selfhost",
          lease_id: "lease_selfhost",
        },
        instance: app,
      },
    };
  }

  function serveBundle(
    realization: "static_web" | "process",
    placement: Record<string, unknown>,
  ) {
    const requests: Array<{ url: string; init?: RequestInit }> = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        requests.push({ url, init });
        if (url.endsWith("/prepare")) {
          return Response.json({
            bundle_id: "bnd_selfhost",
            upload_required: false,
            validation_status: "ready",
          });
        }
        if (url.endsWith("/bnd_selfhost/import-app") && init?.method === "POST") {
          return Response.json(
            { import_request: { request_id: "pir_selfhost", status: "preparing" } },
            { status: 202 },
          );
        }
        if (url.includes("/bnd_selfhost/import-app?")) {
          return Response.json(importStatus(placement));
        }
        if (url.endsWith("/bnd_selfhost")) {
          return Response.json(bundleStatus(realization));
        }
        return Response.json({ error: "unexpected" }, { status: 500 });
      }),
    );
    return requests;
  }

  const posted = (requests: Array<{ url: string; init?: RequestInit }>) =>
    requests.find(
      (request) =>
        request.init?.method === "POST" &&
        request.url.endsWith("/import-app"),
    );

  it("imports a Static Web route on managed placement, naming no Runner", async () => {
    const requests = serveBundle("static_web", { kind: "managed" });
    const resolvePlacement = vi.fn(() => ({ kind: "managed" as const }));

    await importPortableApplication(
      new File([bytes], "static.capsule"),
      vi.fn(),
      new AbortController().signal,
      "all_declared",
      undefined,
      resolvePlacement,
    );

    expect(resolvePlacement).toHaveBeenCalledWith({
      derivation_ref: derivation,
      realization: "static_web",
    });
    expect(JSON.parse(String(posted(requests)?.init?.body))).toEqual({
      derivation_ref: derivation,
      accepted_session_surfaces: PWA_ACCEPTED_SESSION_SURFACES,
      placement: { kind: "managed" },
    });
  });

  it("runs every other route on the Runner the placement resolver chose", async () => {
    const requests = serveBundle("process", {
      kind: "user_runner",
      runner_id: "runner-1",
    });
    const resolvePlacement = vi.fn(() => ({
      kind: "user_runner" as const,
      runner_id: "runner-1",
    }));

    await importPortableApplication(
      new File([bytes], "process.capsule"),
      vi.fn(),
      new AbortController().signal,
      "all_declared",
      undefined,
      resolvePlacement,
    );

    expect(resolvePlacement).toHaveBeenCalledWith({
      derivation_ref: derivation,
      realization: "process",
    });
    expect(JSON.parse(String(posted(requests)?.init?.body))).toEqual({
      derivation_ref: derivation,
      accepted_session_surfaces: PWA_ACCEPTED_SESSION_SURFACES,
      placement: { kind: "user_runner", runner_id: "runner-1" },
    });
  });

  it("resolves the placement before any import request is sent", async () => {
    const requests = serveBundle("process", {
      kind: "user_runner",
      runner_id: "runner-1",
    });
    const resolvePlacement = vi.fn(() => {
      throw new Error("Choose a Runner for this app.");
    });

    await expect(
      importPortableApplication(
        new File([bytes], "process.capsule"),
        vi.fn(),
        new AbortController().signal,
        "all_declared",
        undefined,
        resolvePlacement,
      ),
    ).rejects.toThrow("Choose a Runner for this app.");
    expect(posted(requests)).toBeUndefined();
  });

  it("adds a Static Web app to the Library on managed placement", async () => {
    const requests = serveBundle("static_web", { kind: "managed" });
    const resolvePlacement = vi.fn(() => ({ kind: "managed" as const }));

    const result = await addStoppedPortableApplication(
      new File([bytes], "static.capsule"),
      vi.fn(),
      new AbortController().signal,
      async () => ({}),
      resolvePlacement,
      vi.fn(),
    );

    expect(result.instance_id).toBe(app.instance_id);
    expect(resolvePlacement).toHaveBeenCalledWith({
      derivation_ref: derivation,
      realization: "static_web",
    });
    expect(JSON.parse(String(posted(requests)?.init?.body))).toEqual({
      start: false,
      derivation_ref: derivation,
      placement: { kind: "managed" },
      bindings: {},
    });
  });
});
