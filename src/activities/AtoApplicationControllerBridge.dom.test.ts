// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";

import { createAtoApplicationControllerBridge } from "../shared/AtoApplicationControllerBridge";

describe("AtoApplicationControllerBridge", () => {
  afterEach(() => {
    window.location.hash = "";
    vi.restoreAllMocks();
  });

  it("keeps app-specific input actor-local until the authorized parent configures it", () => {
    const origin = window.location.origin;
    const channelToken = "channel_controller_surface_0123456789";
    const instanceId = "instance_controller_surface_01";
    window.location.hash = new URLSearchParams({
      controller_surface: "1",
      parent_origin: origin,
      channel_token: channelToken,
      instance_id: instanceId,
      run_id: "run_controller_surface_01",
    }).toString();
    const post = vi.spyOn(window, "postMessage");
    const bridge = createAtoApplicationControllerBridge([origin]);
    expect(
      bridge.dispatchOperation("ato.playground.world@1", "transform", {
        type: "transform",
      }),
    ).toBe(false);

    window.dispatchEvent(
      new MessageEvent("message", {
        origin,
        source: window,
        data: {
          protocol: "ato.application-controller@1",
          channelToken,
          instanceId,
          sequence: 1,
          type: "controller.configure",
          payload: {
            actor_id: "actor_controller_01",
            controller_session_id: "session_controller_01",
            controller_epoch: 2,
            observe: true,
            interact: true,
            protocols: ["ato.browser@1", "ato.playground.world@1"],
            actor_presentation: { display_name: "Aya" },
          },
        },
      }),
    );
    for (const [sequence, stateMode] of [
      [2, "snapshot"],
      [3, "delta"],
    ] as const) {
      window.dispatchEvent(
        new MessageEvent("message", {
          origin,
          source: window,
          data: {
            protocol: "ato.application-controller@1",
            channelToken,
            instanceId,
            sequence,
            type: "controller.observation",
            payload: {
              observation: {
                type: "STATE_OBSERVATION",
                run_seq: sequence - 2,
                protocol_id: "ato.playground.world@1",
                state_mode: stateMode,
                state_revision: sequence - 2,
                state: { mode: stateMode },
              },
            },
          },
        }),
      );
    }
    const observed: number[] = [];
    bridge.subscribeObservation((observation) =>
      observed.push(observation.run_seq),
    );
    expect(observed).toEqual([0, 1]);
    expect(bridge.state()).toMatchObject({
      actor_presentation: { display_name: "Aya" },
    });

    expect(
      bridge.dispatchOperation("ato.playground.world@1", "transform", {
        type: "transform",
      }),
    ).toBe(true);
    expect(post).toHaveBeenLastCalledWith(
      expect.objectContaining({
        type: "controller.operation",
        payload: expect.objectContaining({
          protocol_id: "ato.playground.world@1",
        }),
      }),
      origin,
    );
    expect(
      bridge.dispatchOperation("unadvertised.protocol@1", "change", {
        type: "change",
      }),
    ).toBe(false);
    window.dispatchEvent(
      new MessageEvent("message", {
        origin,
        source: window,
        data: {
          protocol: "ato.application-controller@1",
          channelToken,
          instanceId,
          sequence: 4,
          type: "controller.configure",
          payload: {
            actor_id: "actor_controller_01",
            controller_session_id: "session_controller_01",
            controller_epoch: 2,
            observe: true,
            interact: true,
            protocols: [
              "ato.browser@1",
              "ato.playground.world@1",
              "example.counter@1",
            ],
          },
        },
      }),
    );
    expect(bridge.state()).toMatchObject({
      ready: true,
      protocols: expect.arrayContaining(["example.counter@1"]),
    });
    bridge.dispose();
  });
});
