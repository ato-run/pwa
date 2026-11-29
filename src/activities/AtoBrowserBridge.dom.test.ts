// @vitest-environment jsdom

import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  BrowserDomOperationAdapter,
  BrowserDomTextObservationAdapter,
  createAtoBrowserBridge,
} from "@/shared/AtoBrowserBridge";
import type { BrowserRunnerCapabilityClaims } from "@/shared/BrowserRunnerBridge";

const AUTHORITY: BrowserRunnerCapabilityClaims = {
  activity_id: "activity_01ABCDEFG",
  run_id: "run_01ABCDEFG",
  runner_instance_id: "runner_01ABCDEFG",
  actor_id: "actor_a_01",
  controller_session_id: "controller_session_actor_a_01",
  controller_epoch: 1,
  observe: true,
  interact: true,
  issued_at: "2026-08-28T00:00:00.000Z",
  expires_at: "2026-08-28T01:00:00.000Z",
};

describe("BrowserDomOperationAdapter", () => {
  beforeEach(() => {
    document.body.replaceChildren();
  });

  it("applies click and keyboard through ato.browser@1-compatible DOM events", () => {
    const adapter = new BrowserDomOperationAdapter();
    const button = document.createElement("button");
    const input = document.createElement("input");
    document.body.append(button, input);
    const click = vi.fn();
    const key = vi.fn();
    button.addEventListener("click", click);
    input.addEventListener("keydown", key);
    Object.defineProperty(document, "elementFromPoint", {
      configurable: true,
      value: vi.fn(() => button),
    });

    adapter.apply({
      type: "click",
      x_normalized: 0.5,
      y_normalized: 0.5,
      button: 0,
    });
    input.focus();
    adapter.apply({
      type: "keyboard",
      kind: "key_down",
      code: "Enter",
      modifiers: { alt: false, control: false, meta: false, shift: false },
    });

    expect(click).toHaveBeenCalledOnce();
    expect(key).toHaveBeenCalledOnce();
    expect((key.mock.calls[0]?.[0] as KeyboardEvent).isTrusted).toBe(false);
  });

  it("applies scroll without inventing a native-input capability", () => {
    const adapter = new BrowserDomOperationAdapter();
    const scrollBy = vi.spyOn(window, "scrollBy").mockImplementation(() => {});
    adapter.apply({ type: "scroll", x: 12, y: -7 });
    expect(scrollBy).toHaveBeenCalledWith({
      left: 12,
      top: -7,
      behavior: "instant",
    });
  });

  it("projects bounded DOM text with connection-bound Actor attribution", () => {
    const adapter = new BrowserDomTextObservationAdapter();
    const button = document.createElement("button");
    button.textContent = "Increment 0";
    button.addEventListener("click", () => {
      button.textContent = "Increment 1";
    });
    document.body.append(button);
    Object.defineProperty(document, "elementFromPoint", {
      configurable: true,
      value: vi.fn(() => button),
    });

    adapter.apply(
      { type: "click", x_normalized: 0.5, y_normalized: 0.5, button: 0 },
      AUTHORITY,
    );

    expect(adapter.project()).toEqual({
      revision: 1,
      summary: {
        projection: "dom_text",
        text: "Increment 1",
        last_actor: "actor_a_01",
      },
    });
  });
});

describe("AtoBrowserBridge media rendezvous", () => {
  it("reuses the existing ato.activity-experience@1 media signal", async () => {
    const controllerOrigin = "https://controller.example";
    const channelToken = "channel_token_0123456789_abcdefgh";
    const instanceId = "instance_browser_runner_01";
    const runId = "run_browser_runner_01";
    const postMessageMock = vi.fn();
    const controllerWindow = {
      postMessage: postMessageMock,
    } as unknown as Window;
    Object.defineProperty(window, "opener", {
      configurable: true,
      value: controllerWindow,
    });
    window.location.hash = new URLSearchParams({
      parent_origin: controllerOrigin,
      channel_token: channelToken,
      instance_id: instanceId,
      seat_id: "0",
      run_id: runId,
    }).toString();

    const channel = {
      label: "ato.browser.control.v1",
      ordered: true,
      readyState: "connecting",
      addEventListener: vi.fn(),
      send: vi.fn(),
      close: vi.fn(),
    } as unknown as RTCDataChannel;
    let localDescription: RTCSessionDescriptionInit | null = null;
    const peer = {
      get localDescription() {
        return localDescription;
      },
      remoteDescription: null as RTCSessionDescription | null,
      connectionState: "new" as RTCPeerConnectionState,
      onicecandidate: null,
      onconnectionstatechange: null,
      createDataChannel: vi.fn(() => channel),
      createOffer: vi.fn(async () => ({ type: "offer", sdp: "v=0-offer" })),
      setLocalDescription: vi.fn(
        async (description: RTCSessionDescriptionInit) => {
          localDescription = description;
        },
      ),
      setRemoteDescription: vi.fn(async () => undefined),
      addIceCandidate: vi.fn(async () => undefined),
      close: vi.fn(),
    } as unknown as RTCPeerConnection;
    const bridge = createAtoBrowserBridge({
      allowedControllerOrigins: [controllerOrigin],
      allowedCapabilityVerifierOrigins: ["https://api.example"],
      createPeerConnection: () => peer,
    });
    const childMessage = (
      sequence: number,
      type: string,
      payload: Record<string, unknown>,
    ) =>
      new MessageEvent("message", {
        origin: controllerOrigin,
        source: controllerWindow,
        data: {
          protocol: "ato.activity-experience@1",
          channelToken,
          instanceId,
          sequence,
          type,
          payload,
        },
      });

    window.dispatchEvent(
      childMessage(1, "experience.configure", {
        run_id: runId,
        browser_runner: {
          activity_id: "activity_browser_runner_01",
          runner_instance_id: "runner_browser_runner_01",
          capability_verifier_url:
            "https://api.example/v1/browser-runner/peer-capability/verify",
        },
      }),
    );
    await vi.waitFor(() => {
      expect(controllerWindow.postMessage).toHaveBeenCalledWith(
        expect.objectContaining({ type: "experience.ready" }),
        controllerOrigin,
      );
    });

    expect(
      bridge.dispatchOperation("example.counter@1", "increment", {
        type: "increment",
      }),
    ).toBe(false);
    expect(
      postMessageMock.mock.calls.some(
        (call: unknown[]) =>
          (call[0] as { type?: unknown }).type ===
          "experience.browser-runner.operation",
      ),
    ).toBe(false);

    window.dispatchEvent(
      childMessage(2, "experience.browser-runner.controller-ready", {
        actor_id: "actor_browser_runner_01",
        controller_session_id: "session_browser_runner_01",
        controller_epoch: 1,
        observe: true,
        interact: true,
      }),
    );
    await vi.waitFor(() => expect(bridge.controllerState().ready).toBe(true));
    expect(
      bridge.dispatchOperation("example.counter@1", "increment", {
        type: "increment",
      }),
    ).toBe(true);
    expect(controllerWindow.postMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "experience.browser-runner.operation",
        payload: {
          protocol_id: "example.counter@1",
          kind: "increment",
          payload: { type: "increment" },
        },
      }),
      controllerOrigin,
    );

    window.dispatchEvent(
      childMessage(3, "experience.media.start", {
        peer_id: "peer_browser_runner_01",
        generation: 1,
        seat: 0,
        ice_servers: [],
      }),
    );
    await vi.waitFor(() => {
      expect(controllerWindow.postMessage).toHaveBeenCalledWith(
        expect.objectContaining({
          type: "experience.media.offer",
          payload: {
            peer_id: "peer_browser_runner_01",
            generation: 1,
            seat: 0,
            sdp: "v=0-offer",
          },
        }),
        controllerOrigin,
      );
    });

    bridge.dispose();
    window.location.hash = "";
    Object.defineProperty(window, "opener", {
      configurable: true,
      value: null,
    });
  });
});
