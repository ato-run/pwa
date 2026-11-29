import { describe, expect, it } from "vitest";

import {
  BROWSER_SURFACE_PROFILE,
  PIXEL_STREAM_PROFILE,
  PWA_ACCEPTED_SESSION_SURFACES,
  TERMINAL_SURFACE_PROFILE,
  WEB_SURFACE_PROFILE,
  acceptedSessionSurfaces,
  sessionSurfaceFromEnvelope,
} from "./sessionSurface";
import surfaceFixtures from "./fixtures/session-surface-v1.json";

const WEB_SURFACE_FIXTURE = surfaceFixtures.canonical_web_wins;
const PIXEL_SURFACE_FIXTURE = surfaceFixtures.canonical_pixel;
const TERMINAL_SURFACE_FIXTURE = surfaceFixtures.canonical_terminal;

describe("session surface contract", () => {
  it("keeps optional physical controls separate from the immutable descriptor", () => {
    const controls = { clipboard_paste: true, framebuffer_resize: false };
    const fixture = structuredClone(PIXEL_SURFACE_FIXTURE);
    const value = sessionSurfaceFromEnvelope({ ...fixture, surface: {
      ...fixture.surface, access: { ...fixture.surface.access, surface_controls: controls },
    } });
    expect(value?.kind).toBe("pixel_stream");
    if (value?.kind !== "pixel_stream") throw new Error("pixel expected");
    expect(value.access.surfaceControls).toEqual(controls);
    expect(value.descriptor).not.toHaveProperty("surface_controls");
    for (const invalid of [null, {}, {clipboard_paste:true}, {...controls, framebuffer_resize:"true"}, {...controls, extra:true}]) {
      expect(sessionSurfaceFromEnvelope({...fixture, surface:{...fixture.surface,
        access:{...fixture.surface.access,surface_controls:invalid}}})?.kind).toBe("unsupported");
    }
  });
  it("parses browser Try and shared Join through the same v1 contract", () => {
    const base = {
      surface_contract_version: "1",
      surface: {
        descriptor: {
          kind: "browser",
          profile: BROWSER_SURFACE_PROFILE,
          surface_id: "participation-1",
          transport: "jpeg_control_v1",
        },
        access: {
          connect_url: "https://surface.example.test/connect",
          expires_at: "2026-08-26T01:00:00.000Z",
          generation: 0,
        },
      },
    };
    expect(sessionSurfaceFromEnvelope(base)).toMatchObject({
      kind: "browser",
      descriptor: { transport: "jpeg_control_v1" },
      access: { connectUrl: "https://surface.example.test/connect" },
    });
    expect(
      sessionSurfaceFromEnvelope({
        ...base,
        surface: {
          descriptor: {
            ...base.surface.descriptor,
            transport: "activity_room_webrtc",
          },
          access: {
            activity_id: "activity-1",
            credential: "short-lived-participation-capability",
            expires_at: "2026-08-26T01:00:00.000Z",
            generation: 0,
          },
        },
      }),
    ).toMatchObject({
      kind: "browser",
      descriptor: { transport: "activity_room_webrtc" },
      access: { activityId: "activity-1" },
    });
  });

  it("advertises the Web and pixel-stream profiles accepted by the PWA", () => {
    expect(PWA_ACCEPTED_SESSION_SURFACES).toEqual([
      { kind: "web", profiles: ["ato.web-surface.v1"] },
      { kind: "pixel_stream", profiles: ["ato.pixel-stream.v1"] },
    ]);
  });

  it("advertises Terminal only when its build-time feature flag is enabled", () => {
    expect(acceptedSessionSurfaces({ terminalEnabled: true })).toEqual([
      { kind: "web", profiles: ["ato.web-surface.v1"] },
      { kind: "pixel_stream", profiles: ["ato.pixel-stream.v1"] },
      { kind: "terminal", profiles: ["ato.terminal-surface.v1"] },
    ]);
  });

  it("reads a v1 Web fixture from descriptor/access and ignores dual-written legacy fields", () => {
    expect(sessionSurfaceFromEnvelope(WEB_SURFACE_FIXTURE)).toEqual({
      kind: "web",
      contractVersion: "1",
      source: "contract",
      descriptor: {
        kind: "web",
        profile: WEB_SURFACE_PROFILE,
        surfaceId: "surface-web-1",
        embedPolicy: "sandboxed",
      },
      access: {
        connectUrl: "https://surface.example.test/",
        expiresAt: "2026-07-14T01:00:00.000Z",
        generation: 2,
      },
    });
  });

  it("reads a v1 pixel-stream fixture while keeping descriptor and rotating access separate", () => {
    expect(sessionSurfaceFromEnvelope(PIXEL_SURFACE_FIXTURE)).toEqual({
      kind: "pixel_stream",
      contractVersion: "1",
      source: "contract",
      descriptor: {
        kind: "pixel_stream",
        profile: PIXEL_STREAM_PROFILE,
        surfaceId: "surface-pixel-1",
        transport: "rfb_websocket",
        viewport: { width: 1280, height: 720 },
        capabilities: {
          pointer: true,
          keyboard: "us",
          clipboard: false,
          audio: false,
          file_transfer: false,
          accessibility: "pixel_only",
          max_fps: 30,
        },
      },
      access: {
        connectUrl: "wss://surface.example.test/__ato/surface",
        authExchangeUrl: "https://surface.example.test/__ato/surface/access",
        expiresAt: "2026-07-14T01:00:00.000Z",
        generation: 3,
      },
    });
  });

  it("reads the canonical Terminal descriptor without synthesizing app_url", () => {
    expect(sessionSurfaceFromEnvelope(TERMINAL_SURFACE_FIXTURE)).toEqual({
      kind: "terminal",
      contractVersion: "1",
      source: "contract",
      descriptor: {
        kind: "terminal",
        profile: TERMINAL_SURFACE_PROFILE,
        surfaceId: "surface-terminal-1",
        transport: "terminal_websocket",
        capabilities: {
          input: true,
          resize: true,
          clipboard: false,
          fileTransfer: false,
          recording: false,
          encoding: "utf-8",
        },
      },
      access: {
        connectUrl: "wss://terminal.example.test/__ato/surface",
        authExchangeUrl: "https://terminal.example.test/__ato/surface/access",
        expiresAt: "2026-07-14T01:00:00.000Z",
        generation: 4,
      },
    });
  });

  it("rejects insecure, cross-host, or capability-widened Terminal access", () => {
    for (const patch of [
      { connect_url: "ws://terminal.example.test/__ato/surface" },
      { auth_exchange_url: "https://other.example.test/__ato/surface/access" },
    ]) {
      expect(
        sessionSurfaceFromEnvelope({
          ...TERMINAL_SURFACE_FIXTURE,
          surface: {
            ...TERMINAL_SURFACE_FIXTURE.surface,
            access: { ...TERMINAL_SURFACE_FIXTURE.surface.access, ...patch },
          },
        }),
      ).toMatchObject({
        kind: "unsupported",
        code: "invalid_session_surface",
        rawKind: "terminal",
      });
    }
    expect(
      sessionSurfaceFromEnvelope({
        ...TERMINAL_SURFACE_FIXTURE,
        surface: {
          ...TERMINAL_SURFACE_FIXTURE.surface,
          descriptor: {
            ...TERMINAL_SURFACE_FIXTURE.surface.descriptor,
            capabilities: {
              ...TERMINAL_SURFACE_FIXTURE.surface.descriptor.capabilities,
              clipboard: true,
            },
          },
        },
      }),
    ).toMatchObject({ kind: "unsupported", code: "invalid_session_surface" });
  });

  it("synthesizes a legacy Web surface only when the new surface field is absent", () => {
    expect(
      sessionSurfaceFromEnvelope(surfaceFixtures.legacy_web_when_absent),
    ).toEqual({
      kind: "web",
      contractVersion: "1",
      source: "legacy_app_url",
      descriptor: {
        kind: "web",
        profile: WEB_SURFACE_PROFILE,
        surfaceId: null,
        embedPolicy: "external_only",
      },
      access: {
        connectUrl: "https://legacy.example.test/",
        expiresAt: "2026-07-14T01:00:00.000Z",
        generation: 0,
      },
    });
  });

  it("returns typed invalid for a malformed authoritative surface instead of falling back to app_url", () => {
    expect(
      sessionSurfaceFromEnvelope(surfaceFixtures.malformed_canonical),
    ).toMatchObject({ kind: "unsupported", code: "invalid_session_surface" });

    expect(
      sessionSurfaceFromEnvelope({
        ...WEB_SURFACE_FIXTURE,
        surface: {
          ...WEB_SURFACE_FIXTURE.surface,
          descriptor: {
            profile: WEB_SURFACE_PROFILE,
            surface_id: "surface-web-1",
            embed_policy: "sandboxed",
          },
        },
      }),
    ).toMatchObject({ kind: "unsupported", code: "invalid_session_surface" });
  });

  it("rejects insecure or cross-host access endpoints in the authoritative contract", () => {
    expect(
      sessionSurfaceFromEnvelope({
        ...PIXEL_SURFACE_FIXTURE,
        surface: {
          ...PIXEL_SURFACE_FIXTURE.surface,
          access: {
            ...PIXEL_SURFACE_FIXTURE.surface.access,
            connect_url: "ws://surface.example.test/surface",
          },
        },
      }),
    ).toMatchObject({ kind: "unsupported", code: "invalid_session_surface" });

    expect(
      sessionSurfaceFromEnvelope({
        ...PIXEL_SURFACE_FIXTURE,
        surface: {
          ...PIXEL_SURFACE_FIXTURE.surface,
          access: {
            ...PIXEL_SURFACE_FIXTURE.surface.access,
            auth_exchange_url: "https://other.example.test/auth/exchange",
          },
        },
      }),
    ).toMatchObject({ kind: "unsupported", code: "invalid_session_surface" });
  });

  it("fails closed when an authenticated pixel surface omits auth exchange, even with legacy app_url", () => {
    expect(
      sessionSurfaceFromEnvelope({
        ...PIXEL_SURFACE_FIXTURE,
        app_url: "https://legacy-must-not-win.example.test/",
        surface: {
          ...PIXEL_SURFACE_FIXTURE.surface,
          access: {
            connect_url: "wss://surface.example.test/surface",
            expires_at: "2026-07-14T01:00:00Z",
            generation: 3,
          },
        },
      }),
    ).toMatchObject({
      kind: "unsupported",
      code: "invalid_session_surface",
      rawKind: "pixel_stream",
    });
  });

  it("rejects client-driven resize in the fixed-viewport pixel v1 profile", () => {
    expect(
      sessionSurfaceFromEnvelope({
        ...PIXEL_SURFACE_FIXTURE,
        surface: {
          ...PIXEL_SURFACE_FIXTURE.surface,
          descriptor: {
            ...PIXEL_SURFACE_FIXTURE.surface.descriptor,
            capabilities: {
              ...PIXEL_SURFACE_FIXTURE.surface.descriptor.capabilities,
              resize: true,
            },
          },
        },
      }),
    ).toMatchObject({ kind: "unsupported", code: "invalid_session_surface" });
  });

  it("returns typed unsupported for unknown kind/profile instead of treating it as Web", () => {
    expect(
      sessionSurfaceFromEnvelope(surfaceFixtures.unknown_canonical),
    ).toMatchObject({
      kind: "unsupported",
      code: "unsupported_session_surface",
      rawKind: "future_surface",
    });

    expect(
      sessionSurfaceFromEnvelope({
        ...WEB_SURFACE_FIXTURE,
        surface: {
          ...WEB_SURFACE_FIXTURE.surface,
          descriptor: {
            ...WEB_SURFACE_FIXTURE.surface.descriptor,
            profile: "ato.web-surface.v2",
          },
        },
      }),
    ).toMatchObject({
      kind: "unsupported",
      code: "unsupported_session_surface",
      rawKind: "web",
    });
  });
  it("preserves bounded paired Native Terminal dimensions and refuses partial or invalid sizes", () => {
    const original = TERMINAL_SURFACE_FIXTURE.surface.descriptor;
    for (const [cols, rows] of [
      [2, 2],
      [120, 40],
      [500, 200],
    ]) {
      const parsed = sessionSurfaceFromEnvelope({
        ...TERMINAL_SURFACE_FIXTURE,
        surface: {
          ...TERMINAL_SURFACE_FIXTURE.surface,
          descriptor: {
            ...original,
            capabilities: { ...original.capabilities, cols, rows },
          },
        },
      });
      expect(parsed).toMatchObject({
        kind: "terminal",
        descriptor: { capabilities: { cols, rows } },
      });
    }
    for (const [cols, rows] of [
      [1, 24],
      [501, 24],
      [80, 201],
      [80, 1],
      [80.5, 24],
      [NaN, 24],
      [80, undefined],
      [undefined, 24],
      [null, 24],
    ]) {
      expect(
        sessionSurfaceFromEnvelope({
          ...TERMINAL_SURFACE_FIXTURE,
          app_url: "https://legacy.example.test/",
          surface: {
            ...TERMINAL_SURFACE_FIXTURE.surface,
            descriptor: {
              ...original,
              capabilities: { ...original.capabilities, cols, rows },
            },
          },
        }),
      ).toMatchObject({ kind: "unsupported", code: "invalid_session_surface" });
    }
    const legacy = sessionSurfaceFromEnvelope(TERMINAL_SURFACE_FIXTURE);
    expect(legacy).not.toHaveProperty("descriptor.capabilities.cols");
    expect(legacy).not.toHaveProperty("descriptor.capabilities.rows");
  });
});
