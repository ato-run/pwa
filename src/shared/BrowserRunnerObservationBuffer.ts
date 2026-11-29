import type { BrowserRunnerStateObservation } from "./BrowserRunnerBridge";

export interface BrowserRunnerObservationSource {
  subscribe(
    listener: (observation: BrowserRunnerStateObservation) => void,
  ): () => void;
  requestSnapshot(protocolId: string): void;
}

/**
 * Framework-independent replay buffer for opaque Runner state. A snapshot
 * supersedes older entries for its Protocol; subsequent deltas are retained
 * in run order so UI render batching can never collapse application events.
 * Crossing the retention threshold pauses that Protocol and requests a fresh
 * Runner snapshot; a generic delta tail is never treated as a new baseline.
 */
export class BrowserRunnerObservationBuffer
  implements BrowserRunnerObservationSource
{
  private readonly entries: BrowserRunnerStateObservation[] = [];
  private readonly listeners = new Set<
    (observation: BrowserRunnerStateObservation) => void
  >();
  private readonly awaitingSnapshots = new Set<string>();

  constructor(
    private readonly maxEntries = 2_048,
    private readonly requestFreshSnapshot?: (
      protocolId: string,
    ) => boolean | void,
  ) {
    if (!Number.isSafeInteger(maxEntries) || maxEntries < 1) {
      throw new TypeError("maxEntries must be a positive integer");
    }
  }

  accept(observation: BrowserRunnerStateObservation): void {
    const protocolId = observation.protocol_id ?? "ato.browser@1";
    const mode = observation.state_mode ?? "snapshot";
    if (mode === "delta" && this.awaitingSnapshots.has(protocolId)) {
      return;
    }
    let latest: BrowserRunnerStateObservation | undefined;
    for (let index = this.entries.length - 1; index >= 0; index -= 1) {
      if (
        (this.entries[index].protocol_id ?? "ato.browser@1") === protocolId
      ) {
        latest = this.entries[index];
        break;
      }
    }
    if (
      mode === "delta" &&
      latest &&
      observation.run_seq <= latest.run_seq
    ) return;
    if (mode === "snapshot") {
      this.awaitingSnapshots.delete(protocolId);
      for (let index = this.entries.length - 1; index >= 0; index -= 1) {
        if (
          (this.entries[index].protocol_id ?? "ato.browser@1") === protocolId
        ) {
          this.entries.splice(index, 1);
        }
      }
    }
    this.entries.push(observation);
    this.entries.sort((left, right) => left.run_seq - right.run_seq);
    for (const listener of this.listeners) listener(observation);
    if (this.entries.length > this.maxEntries) {
      this.requestSnapshot(protocolId);
    }
  }

  subscribe(
    listener: (observation: BrowserRunnerStateObservation) => void,
  ): () => void {
    this.listeners.add(listener);
    for (const observation of this.entries) listener(observation);
    return () => this.listeners.delete(listener);
  }

  snapshot(): readonly BrowserRunnerStateObservation[] {
    return [...this.entries];
  }

  requestSnapshot(protocolId: string): void {
    if (this.awaitingSnapshots.has(protocolId) || !this.requestFreshSnapshot) {
      return;
    }
    this.awaitingSnapshots.add(protocolId);
    const previous = this.entries.filter(
      (entry) => (entry.protocol_id ?? "ato.browser@1") === protocolId,
    );
    for (let index = this.entries.length - 1; index >= 0; index -= 1) {
      if ((this.entries[index].protocol_id ?? "ato.browser@1") === protocolId) {
        this.entries.splice(index, 1);
      }
    }
    if (this.requestFreshSnapshot(protocolId) === false) {
      this.awaitingSnapshots.delete(protocolId);
      this.entries.push(...previous);
      this.entries.sort((left, right) => left.run_seq - right.run_seq);
    }
  }

  clear(): void {
    this.entries.length = 0;
    this.awaitingSnapshots.clear();
  }
}
