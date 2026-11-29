import { describe, expect, it, vi } from "vitest";

import type { BrowserRunnerStateObservation } from "./BrowserRunnerBridge";
import { BrowserRunnerObservationBuffer } from "./BrowserRunnerObservationBuffer";

const protocolId = "example.counter@1";

function observation(
  runSeq: number,
  stateMode: "snapshot" | "delta",
): BrowserRunnerStateObservation {
  return {
    type: "STATE_OBSERVATION",
    run_seq: runSeq,
    protocol_id: protocolId,
    state_mode: stateMode,
    state_revision: runSeq,
    state: stateMode === "snapshot" ? { count: runSeq } : { add: 1 },
  };
}

describe("BrowserRunnerObservationBuffer", () => {
  it("replaces an overflowing delta history with a fresh snapshot baseline", () => {
    const requestSnapshot = vi.fn();
    const buffer = new BrowserRunnerObservationBuffer(3, requestSnapshot);
    const live: number[] = [];
    buffer.subscribe((entry) => live.push(entry.run_seq));

    buffer.accept(observation(0, "snapshot"));
    buffer.accept(observation(1, "delta"));
    buffer.accept(observation(2, "delta"));
    buffer.accept(observation(3, "delta"));

    expect(requestSnapshot).toHaveBeenCalledOnce();
    expect(requestSnapshot).toHaveBeenCalledWith(protocolId);
    expect(buffer.snapshot()).toEqual([]);

    // Consumers pause rather than observing a delta without a baseline while
    // the replacement snapshot is in flight.
    buffer.accept(observation(4, "delta"));
    expect(live).toEqual([0, 1, 2, 3]);
    expect(buffer.snapshot()).toEqual([]);

    buffer.accept(observation(4, "snapshot"));
    buffer.accept(observation(5, "delta"));
    expect(live).toEqual([0, 1, 2, 3, 4, 5]);
    const replayed: number[] = [];
    buffer.subscribe((entry) => replayed.push(entry.run_seq));
    expect(replayed).toEqual([4, 5]);
  });
});
