import {
  BROWSER_RUNNER_DATA_CHANNEL_LABEL,
  BrowserRunnerBridge,
  DataChannelRunnerConnection,
  MessagePortRunnerConnection,
  type BrowserEvent,
  type BrowserRunnerBridgeOptions,
  type BrowserRunnerCapabilityClaims,
  type BrowserRunnerIdentity,
  type BrowserRunnerStateProjection,
  type RunnerProtocolAdapter,
  type RunnerProtocolPayload,
} from "./BrowserRunnerBridge";

const EXPERIENCE_PROTOCOL = "ato.activity-experience@1" as const;
export const ATO_BROWSER_BRIDGE_READY_EVENT = "ato:browser-bridge-ready";
const ID = /^[A-Za-z0-9_-]{8,160}$/;
const CHANNEL_TOKEN = /^[A-Za-z0-9_-]{32,128}$/;

interface ExperienceEnvelope {
  protocol: typeof EXPERIENCE_PROTOCOL;
  channelToken: string;
  instanceId: string;
  sequence: number;
  type: string;
  payload: Record<string, unknown>;
}

interface WindowPeerIdentity {
  parentOrigin: string;
  channelToken: string;
  instanceId: string;
  runId: string;
  seat: 0 | 1;
}

interface MediaSignal {
  peer_id: string;
  generation: number;
  seat: 0 | 1;
}

interface MediaPeer {
  signal: MediaSignal;
  peer: RTCPeerConnection;
  pendingIce: Array<RTCIceCandidateInit | null>;
}

export interface AtoBrowserBridgeOptions {
  allowedControllerOrigins: readonly string[];
  allowedCapabilityVerifierOrigins: readonly string[];
  applyOperation?: BrowserRunnerBridgeOptions["applyOperation"];
  stateProvider?: () => BrowserRunnerStateProjection;
  protocolAdapters?: readonly RunnerProtocolAdapter[];
  createPeerConnection?: (configuration: RTCConfiguration) => RTCPeerConnection;
}

export interface AtoBrowserBridgeHandle {
  registerStateProvider(
    provider: () => BrowserRunnerStateProjection,
  ): () => void;
  registerProtocolAdapter(adapter: RunnerProtocolAdapter): () => void;
  controllerState(): AtoBrowserControllerState;
  subscribeControllerState(
    listener: (state: AtoBrowserControllerState) => void,
  ): () => void;
  dispatchOperation(
    protocolId: string,
    kind: string,
    payload: RunnerProtocolPayload,
  ): boolean;
  dispose(): void;
}

export type AtoBrowserControllerState =
  | { ready: false }
  | {
      ready: true;
      actor_id: string;
      controller_session_id: string;
      controller_epoch: number;
      observe: boolean;
      interact: boolean;
    };

declare global {
  interface Window {
    atoBrowserBridge?: AtoBrowserBridgeHandle;
  }
}

/**
 * Installs the same Runner implementation for an injected static artifact or
 * a cooperative external site. The embedding shape is deliberately a generic
 * Window peer: both `parent` and `opener` are supported.
 */
export function createAtoBrowserBridge(
  options: AtoBrowserBridgeOptions,
): AtoBrowserBridgeHandle {
  return new AtoBrowserDocumentBridge(options);
}

class AtoBrowserDocumentBridge implements AtoBrowserBridgeHandle {
  private readonly identity: WindowPeerIdentity;
  private readonly peerWindow: Window;
  private readonly allowedVerifierOrigins: ReadonlySet<string>;
  private readonly createPeerConnection: (
    configuration: RTCConfiguration,
  ) => RTCPeerConnection;
  private readonly domAdapter = new BrowserDomOperationAdapter();
  private readonly media = new Map<string, MediaPeer>();
  private outboundSequence = 0;
  private inboundSequence = 0;
  private state: "loading" | "paused" | "running" | "ended" = "loading";
  private runner: BrowserRunnerBridge | null = null;
  private pendingStateProvider?: () => BrowserRunnerStateProjection;
  private readonly pendingProtocolAdapters = new Map<
    string,
    RunnerProtocolAdapter
  >();
  private currentControllerState: AtoBrowserControllerState = { ready: false };
  private readonly controllerStateListeners = new Set<
    (state: AtoBrowserControllerState) => void
  >();
  private disposed = false;

  constructor(private readonly options: AtoBrowserBridgeOptions) {
    const allowedControllerOrigins = validatedOrigins(
      options.allowedControllerOrigins,
    );
    this.allowedVerifierOrigins = validatedOrigins(
      options.allowedCapabilityVerifierOrigins,
    );
    this.identity = parseWindowPeerIdentity(
      window.location.hash,
      allowedControllerOrigins,
    );
    const peerWindow = window.parent !== window ? window.parent : window.opener;
    if (!peerWindow) throw new Error("controller_window_unavailable");
    this.peerWindow = peerWindow;
    this.pendingStateProvider = options.stateProvider;
    for (const adapter of options.protocolAdapters ?? []) {
      if (this.pendingProtocolAdapters.has(adapter.protocol_id)) {
        throw new Error(`protocol_already_registered:${adapter.protocol_id}`);
      }
      this.pendingProtocolAdapters.set(adapter.protocol_id, adapter);
    }
    this.createPeerConnection =
      options.createPeerConnection ??
      ((configuration) => new RTCPeerConnection(configuration));
    window.addEventListener("message", this.receiveWindowMessage);
    window.addEventListener("pagehide", this.dispose, { once: true });
    this.post("experience.hello", {
      capabilities: [
        EXPERIENCE_PROTOCOL,
        "ato.browser@1",
        "browser_dom",
        "remote_multi_actor",
      ],
      run_id: this.identity.runId,
    });
  }

  registerStateProvider(
    provider: () => BrowserRunnerStateProjection,
  ): () => void {
    this.pendingStateProvider = provider;
    const unregister = this.runner?.registerStateProvider(provider);
    return () => {
      unregister?.();
      if (this.pendingStateProvider === provider) {
        this.pendingStateProvider = undefined;
      }
    };
  }

  registerProtocolAdapter(adapter: RunnerProtocolAdapter): () => void {
    if (this.pendingProtocolAdapters.has(adapter.protocol_id)) {
      throw new Error(`protocol_already_registered:${adapter.protocol_id}`);
    }
    this.pendingProtocolAdapters.set(adapter.protocol_id, adapter);
    const unregister = this.runner?.registerProtocolAdapter(adapter);
    return () => {
      unregister?.();
      if (this.pendingProtocolAdapters.get(adapter.protocol_id) === adapter) {
        this.pendingProtocolAdapters.delete(adapter.protocol_id);
      }
    };
  }

  controllerState(): AtoBrowserControllerState {
    return this.currentControllerState;
  }

  subscribeControllerState(
    listener: (state: AtoBrowserControllerState) => void,
  ): () => void {
    this.controllerStateListeners.add(listener);
    listener(this.currentControllerState);
    return () => this.controllerStateListeners.delete(listener);
  }

  dispatchOperation(
    protocolId: string,
    kind: string,
    payload: RunnerProtocolPayload,
  ): boolean {
    if (payload.type !== kind) throw new TypeError("invalid_operation");
    if (
      this.disposed ||
      !this.runner ||
      !this.currentControllerState.ready ||
      !this.currentControllerState.interact
    ) return false;
    this.post("experience.browser-runner.operation", {
      protocol_id: protocolId,
      kind,
      payload,
    });
    return true;
  }

  dispose = (): void => {
    if (this.disposed) return;
    this.disposed = true;
    window.removeEventListener("message", this.receiveWindowMessage);
    for (const current of this.media.values()) {
      current.peer.close();
    }
    this.media.clear();
    this.runner?.dispose("runner_host_left");
    this.runner = null;
    this.updateControllerState({ ready: false });
    this.state = "ended";
  };

  private readonly receiveWindowMessage = (
    event: MessageEvent<unknown>,
  ): void => {
    if (
      event.origin !== this.identity.parentOrigin ||
      event.source !== this.peerWindow ||
      this.disposed
    ) {
      return;
    }
    const envelope = parseExperienceEnvelope(event.data, this.identity);
    if (!envelope || envelope.sequence <= this.inboundSequence) {
      this.post("experience.error", { code: "invalid_command" });
      return;
    }
    this.inboundSequence = envelope.sequence;
    void this.handle(envelope, event.ports).catch(() => {
      this.post("experience.error", { code: "invalid_command" });
    });
  };

  private async handle(
    envelope: ExperienceEnvelope,
    ports: readonly MessagePort[],
  ): Promise<void> {
    switch (envelope.type) {
      case "experience.configure":
        await this.configure(envelope.payload);
        return;
      case "experience.browser-runner.connect":
        requireExactKeys(envelope.payload, []);
        if (!this.runner || ports.length !== 1) {
          throw new Error("runner_unavailable");
        }
        this.runner.serve(
          new MessagePortRunnerConnection(
            `local_${this.identity.instanceId}`,
            ports[0],
          ),
        );
        return;
      case "experience.browser-runner.controller-ready": {
        requireExactKeys(envelope.payload, [
          "actor_id",
          "controller_epoch",
          "controller_session_id",
          "interact",
          "observe",
        ]);
        const next = parseControllerState(envelope.payload);
        this.updateControllerState(next);
        return;
      }
      case "experience.resume":
        requireExactKeys(envelope.payload, []);
        if (this.state !== "paused") throw new Error("invalid_state");
        this.setState("running");
        return;
      case "experience.pause":
        requireExactKeys(envelope.payload, []);
        if (this.state !== "running") throw new Error("invalid_state");
        this.setState("paused");
        return;
      case "experience.media.start":
        await this.startMedia(envelope.payload);
        return;
      case "experience.media.answer":
        await this.answerMedia(envelope.payload);
        return;
      case "experience.media.ice":
        await this.addMediaIce(envelope.payload);
        return;
      case "experience.media.stop":
        requireExactKeys(envelope.payload, [
          "media_generation",
          "peer_id",
          "publisher_connection_id",
          "run_id",
          "subscriber_participant_id",
        ]);
        this.stopMedia(parseMediaSignal(envelope.payload));
        return;
      case "experience.dispose":
        requireExactKeys(envelope.payload, []);
        this.dispose();
        return;
      default:
        throw new Error("unknown_command");
    }
  }

  private async configure(payload: Record<string, unknown>): Promise<void> {
    requireExactKeys(payload, ["browser_runner", "run_id"]);
    if (this.state !== "loading" || payload.run_id !== this.identity.runId) {
      throw new Error("identity_mismatch");
    }
    const config = record(payload.browser_runner);
    requireExactKeys(config, [
      "activity_id",
      "capability_verifier_url",
      "runner_instance_id",
    ]);
    if (
      typeof config.activity_id !== "string" ||
      !ID.test(config.activity_id) ||
      typeof config.runner_instance_id !== "string" ||
      !ID.test(config.runner_instance_id) ||
      typeof config.capability_verifier_url !== "string"
    ) {
      throw new Error("invalid_configuration");
    }
    const verifierUrl = validatedVerifierUrl(
      config.capability_verifier_url,
      this.allowedVerifierOrigins,
    );
    const identity: BrowserRunnerIdentity = {
      activity_id: config.activity_id,
      run_id: this.identity.runId,
      runner_instance_id: config.runner_instance_id,
    };
    this.runner = new BrowserRunnerBridge({
      ...identity,
      expected_origin: this.identity.parentOrigin,
      validateCapability: (capability, expected) =>
        verifyCapability(verifierUrl, capability, expected),
      applyOperation:
        this.options.applyOperation ??
        ((event) => {
          if (this.state !== "running") throw new Error("runner_paused");
          this.domAdapter.apply(event);
        }),
      stateProvider: this.pendingStateProvider,
      protocolAdapters: [...this.pendingProtocolAdapters.values()],
    });
    this.setState("paused");
    this.post("experience.ready", { run_id: this.identity.runId });
  }

  private async startMedia(payload: Record<string, unknown>): Promise<void> {
    requireExactKeys(payload, ["generation", "ice_servers", "peer_id", "seat"]);
    const signal = parseMediaSignal(payload);
    this.requireRun(signal);
    const iceServers = payload.ice_servers;
    if (!Array.isArray(iceServers)) throw new Error("invalid_media");
    this.stopMedia(signal);
    if (!this.runner) throw new Error("runner_unavailable");
    const peer = this.createPeerConnection({
      iceServers: iceServers as RTCIceServer[],
    });
    const current: MediaPeer = { signal, peer, pendingIce: [] };
    this.media.set(signal.peer_id, current);
    const channel = peer.createDataChannel(BROWSER_RUNNER_DATA_CHANNEL_LABEL, {
      ordered: true,
    });
    this.runner.serve(
      new DataChannelRunnerConnection(
        `remote_${signal.peer_id}_${signal.generation}`,
        channel,
      ),
    );
    peer.onicecandidate = (event) => {
      if (!this.isCurrentMedia(current)) return;
      this.post("experience.media.ice", {
        ...signal,
        candidate: event.candidate?.toJSON() ?? null,
      });
    };
    peer.onconnectionstatechange = () => {
      if (!this.isCurrentMedia(current)) return;
      this.post("experience.media.state", {
        ...signal,
        state: peer.connectionState,
      });
      if (
        peer.connectionState === "failed" ||
        peer.connectionState === "closed"
      ) {
        this.stopMedia(signal);
      }
    };
    const offer = await peer.createOffer();
    await peer.setLocalDescription(offer);
    if (!this.isCurrentMedia(current) || !peer.localDescription?.sdp) return;
    this.post("experience.media.offer", {
      ...signal,
      sdp: peer.localDescription.sdp,
    });
  }

  private async answerMedia(payload: Record<string, unknown>): Promise<void> {
    requireExactKeys(payload, ["generation", "peer_id", "seat", "sdp"]);
    const signal = parseMediaSignal(payload);
    this.requireRun(signal);
    if (typeof payload.sdp !== "string" || payload.sdp.length === 0) {
      throw new Error("invalid_media");
    }
    const current = this.requireMedia(signal);
    await current.peer.setRemoteDescription({
      type: "answer",
      sdp: payload.sdp,
    });
    for (const candidate of current.pendingIce.splice(0)) {
      await current.peer.addIceCandidate(candidate);
    }
  }

  private async addMediaIce(payload: Record<string, unknown>): Promise<void> {
    requireExactKeys(payload, ["candidate", "generation", "peer_id", "seat"]);
    const signal = parseMediaSignal(payload);
    this.requireRun(signal);
    const candidate = parseIce(payload.candidate);
    const current = this.requireMedia(signal);
    if (!current.peer.remoteDescription) {
      current.pendingIce.push(candidate);
      return;
    }
    await current.peer.addIceCandidate(candidate);
  }

  private stopMedia(signal: MediaSignal): void {
    this.requireRun(signal);
    const current = this.media.get(signal.peer_id);
    if (!current || !sameMediaSignal(current.signal, signal)) return;
    this.media.delete(signal.peer_id);
    current.peer.close();
  }

  private requireMedia(signal: MediaSignal): MediaPeer {
    const current = this.media.get(signal.peer_id);
    if (!current || !sameMediaSignal(current.signal, signal)) {
      throw new Error("media_identity_mismatch");
    }
    return current;
  }

  private requireRun(signal: MediaSignal): void {
    if (signal.seat !== this.identity.seat) {
      throw new Error("media_identity_mismatch");
    }
  }

  private isCurrentMedia(current: MediaPeer): boolean {
    return this.media.get(current.signal.peer_id) === current;
  }

  private setState(state: "paused" | "running"): void {
    this.state = state;
    this.post("experience.state", { state });
  }

  private updateControllerState(state: AtoBrowserControllerState): void {
    this.currentControllerState = state;
    for (const listener of this.controllerStateListeners) listener(state);
  }

  private post(type: string, payload: Record<string, unknown>): void {
    this.peerWindow.postMessage(
      {
        protocol: EXPERIENCE_PROTOCOL,
        channelToken: this.identity.channelToken,
        instanceId: this.identity.instanceId,
        sequence: ++this.outboundSequence,
        type,
        payload,
      } satisfies ExperienceEnvelope,
      this.identity.parentOrigin,
    );
  }
}

export class BrowserDomOperationAdapter {
  private readonly pointerTargets = new Map<number, Element>();

  apply(event: BrowserEvent): void {
    if (event.type === "keyboard") {
      const target = document.activeElement ?? document.body;
      target.dispatchEvent(
        new KeyboardEvent(event.kind === "key_down" ? "keydown" : "keyup", {
          bubbles: true,
          cancelable: true,
          code: event.code,
          key: keyForCode(event.code),
          altKey: event.modifiers.alt,
          ctrlKey: event.modifiers.control,
          metaKey: event.modifiers.meta,
          shiftKey: event.modifiers.shift,
        }),
      );
      return;
    }
    if (event.type === "scroll") {
      window.scrollBy({ left: event.x, top: event.y, behavior: "instant" });
      return;
    }
    const clientX = event.x_normalized * window.innerWidth;
    const clientY = event.y_normalized * window.innerHeight;
    if (event.type === "click") {
      const target = document.elementFromPoint(clientX, clientY);
      if (!target) throw new Error("target_unavailable");
      if (target instanceof HTMLElement) target.focus({ preventScroll: true });
      target.dispatchEvent(
        new MouseEvent("click", {
          bubbles: true,
          cancelable: true,
          clientX,
          clientY,
          button: event.button,
        }),
      );
      return;
    }
    const target =
      this.pointerTargets.get(event.pointer_id) ??
      document.elementFromPoint(clientX, clientY);
    if (!target) throw new Error("target_unavailable");
    const type = event.kind.replace("_", "");
    if (event.kind === "pointer_down") {
      this.pointerTargets.set(event.pointer_id, target);
    }
    target.dispatchEvent(
      new PointerEvent(type, {
        bubbles: true,
        cancelable: true,
        pointerId: event.pointer_id,
        pointerType: event.pointer_type,
        clientX,
        clientY,
        button: event.button,
        buttons: event.buttons,
      }),
    );
    if (event.kind === "pointer_up" || event.kind === "pointer_cancel") {
      this.pointerTargets.delete(event.pointer_id);
    }
  }
}

/**
 * Optional, software-neutral observation adapter for cooperative documents.
 * It projects bounded visible text after applying an operation and keeps Actor
 * attribution from the connection-bound capability, never from the payload.
 */
export class BrowserDomTextObservationAdapter {
  private readonly operations = new BrowserDomOperationAdapter();
  private revision = 0;
  private lastActor: string | null = null;

  apply(event: BrowserEvent, authority: BrowserRunnerCapabilityClaims): void {
    this.operations.apply(event);
    this.revision += 1;
    this.lastActor = authority.actor_id;
  }

  project(): BrowserRunnerStateProjection {
    return {
      revision: this.revision,
      summary: {
        projection: "dom_text",
        text: visibleDocumentText(),
        last_actor: this.lastActor,
      },
    };
  }
}

function visibleDocumentText(): string {
  return (document.body?.innerText ?? document.body?.textContent ?? "")
    .replace(/\s+/gu, " ")
    .trim()
    .slice(0, 8_192);
}

async function verifyCapability(
  verifierUrl: string,
  capability: string,
  identity: BrowserRunnerIdentity,
): Promise<BrowserRunnerCapabilityClaims> {
  const response = await fetch(verifierUrl, {
    method: "POST",
    headers: {
      authorization: `BrowserRunnerPeer ${capability}`,
      "content-type": "application/json",
    },
    body: JSON.stringify(identity),
    credentials: "omit",
    cache: "no-store",
    referrerPolicy: "no-referrer",
  });
  if (!response.ok) throw new Error("capability_rejected");
  const value = (await response.json()) as { claims?: unknown };
  return record(value.claims) as unknown as BrowserRunnerCapabilityClaims;
}

function parseWindowPeerIdentity(
  hash: string,
  allowedOrigins: ReadonlySet<string>,
): WindowPeerIdentity {
  const params = new URLSearchParams(hash.replace(/^#/u, ""));
  const parentOrigin = exactOrigin(params.get("parent_origin"));
  const channelToken = params.get("channel_token") ?? "";
  const instanceId = params.get("instance_id") ?? "";
  const runId = params.get("run_id") ?? "";
  const seat = params.get("seat_id");
  if (
    params.size !== 5 ||
    !parentOrigin ||
    !allowedOrigins.has(parentOrigin) ||
    !CHANNEL_TOKEN.test(channelToken) ||
    !ID.test(instanceId) ||
    !ID.test(runId) ||
    (seat !== "0" && seat !== "1")
  ) {
    throw new Error("invalid_window_identity");
  }
  return {
    parentOrigin,
    channelToken,
    instanceId,
    runId,
    seat: seat === "0" ? 0 : 1,
  };
}

function parseExperienceEnvelope(
  value: unknown,
  identity: WindowPeerIdentity,
): ExperienceEnvelope | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const envelope = value as Record<string, unknown>;
  if (
    Object.keys(envelope).length !== 6 ||
    envelope.protocol !== EXPERIENCE_PROTOCOL ||
    envelope.channelToken !== identity.channelToken ||
    envelope.instanceId !== identity.instanceId ||
    !Number.isSafeInteger(envelope.sequence) ||
    (envelope.sequence as number) <= 0 ||
    typeof envelope.type !== "string" ||
    !envelope.payload ||
    typeof envelope.payload !== "object" ||
    Array.isArray(envelope.payload)
  ) {
    return null;
  }
  return value as ExperienceEnvelope;
}

function parseControllerState(
  value: Record<string, unknown>,
): Extract<AtoBrowserControllerState, { ready: true }> {
  if (
    typeof value.actor_id !== "string" ||
    !ID.test(value.actor_id) ||
    typeof value.controller_session_id !== "string" ||
    !ID.test(value.controller_session_id) ||
    !Number.isSafeInteger(value.controller_epoch) ||
    (value.controller_epoch as number) <= 0 ||
    typeof value.observe !== "boolean" ||
    typeof value.interact !== "boolean"
  ) {
    throw new Error("invalid_controller_state");
  }
  return {
    ready: true,
    actor_id: value.actor_id,
    controller_session_id: value.controller_session_id,
    controller_epoch: value.controller_epoch as number,
    observe: value.observe,
    interact: value.interact,
  };
}

function parseMediaSignal(value: Record<string, unknown>): MediaSignal {
  if (typeof value.peer_id !== "string" || !ID.test(value.peer_id)) {
    throw new Error("invalid_media");
  }
  if (
    !Number.isSafeInteger(value.generation) ||
    (value.generation as number) <= 0 ||
    (value.seat !== 0 && value.seat !== 1)
  ) {
    throw new Error("invalid_media");
  }
  return {
    peer_id: value.peer_id as string,
    generation: value.generation as number,
    seat: value.seat,
  };
}

function parseIce(value: unknown): RTCIceCandidateInit | null {
  if (value === null) return null;
  const candidate = record(value);
  if (typeof candidate.candidate !== "string") {
    throw new Error("invalid_media");
  }
  return candidate as RTCIceCandidateInit;
}

function sameMediaSignal(left: MediaSignal, right: MediaSignal): boolean {
  return (
    left.peer_id === right.peer_id &&
    left.generation === right.generation &&
    left.seat === right.seat
  );
}

function validatedOrigins(values: readonly string[]): ReadonlySet<string> {
  const result = new Set<string>();
  for (const value of values) {
    const origin = exactOrigin(value);
    if (!origin || origin !== value)
      throw new TypeError("invalid_origin_policy");
    result.add(origin);
  }
  if (result.size === 0) throw new TypeError("empty_origin_policy");
  return result;
}

function validatedVerifierUrl(
  value: string,
  allowedOrigins: ReadonlySet<string>,
): string {
  const url = new URL(value);
  if (
    !allowedOrigins.has(url.origin) ||
    url.username ||
    url.password ||
    url.hash ||
    url.search ||
    url.pathname !== "/v1/browser-runner/peer-capability/verify"
  ) {
    throw new Error("invalid_verifier_url");
  }
  return url.toString();
}

function exactOrigin(value: string | null): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    const local = url.hostname === "localhost" || url.hostname === "127.0.0.1";
    if (
      url.username ||
      url.password ||
      url.pathname !== "/" ||
      url.search ||
      url.hash ||
      (url.protocol !== "https:" && !(url.protocol === "http:" && local))
    ) {
      return null;
    }
    return url.origin;
  } catch {
    return null;
  }
}

function requireExactKeys(
  value: Record<string, unknown>,
  keys: string[],
): void {
  const actual = Object.keys(value).sort();
  const expected = [...keys].sort();
  if (
    actual.length !== expected.length ||
    actual.some((key, index) => key !== expected[index])
  ) {
    throw new Error("invalid_message");
  }
}

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("invalid_message");
  }
  return value as Record<string, unknown>;
}

function keyForCode(code: string): string {
  if (code.startsWith("Key") && code.length === 4) return code.slice(3);
  if (code.startsWith("Digit") && code.length === 6) return code.slice(5);
  return code;
}
