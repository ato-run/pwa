import type {
  BrowserRunnerCapabilityClaims,
  BrowserRunnerStateObservation,
  RunnerProtocolPayload,
} from "./BrowserRunnerBridge";
import { BrowserRunnerObservationBuffer } from "./BrowserRunnerObservationBuffer";

const PROTOCOL = "ato.application-controller@1" as const;
const ID = /^[A-Za-z0-9_-]{8,160}$/;

interface ControllerIdentity {
  parentOrigin: string;
  channelToken: string;
  instanceId: string;
  runId: string;
}

export interface ApplicationControllerActorPresentation {
  display_name: string;
  principal_id?: string;
}

export type ApplicationControllerState =
  | { ready: false }
  | ({
      ready: true;
      protocols: readonly string[];
      actor_presentation?: ApplicationControllerActorPresentation;
    } & Pick<
      BrowserRunnerCapabilityClaims,
      | "actor_id"
      | "controller_session_id"
      | "controller_epoch"
      | "observe"
      | "interact"
    >);

export interface AtoApplicationControllerHandle {
  state(): ApplicationControllerState;
  subscribeState(listener: (state: ApplicationControllerState) => void): () => void;
  subscribeObservation(
    listener: (observation: BrowserRunnerStateObservation) => void,
  ): () => void;
  dispatchOperation(
    protocolId: string,
    kind: string,
    payload: RunnerProtocolPayload,
  ): boolean;
  requestSnapshot(protocolId: string): void;
  dispose(): void;
}

declare global {
  interface Window {
    atoApplicationController?: AtoApplicationControllerHandle;
  }
}

export function isApplicationControllerSurface(hash = window.location.hash): boolean {
  return new URLSearchParams(hash.replace(/^#/, "")).get("controller_surface") === "1";
}

export function createAtoApplicationControllerBridge(
  allowedParentOrigins: readonly string[],
): AtoApplicationControllerHandle {
  const identity = parseIdentity(window.location.hash, allowedParentOrigins);
  const peer = window.parent;
  let sequence = 0;
  let inboundSequence = 0;
  let disposed = false;
  let current: ApplicationControllerState = { ready: false };
  const stateListeners = new Set<(state: ApplicationControllerState) => void>();
  const post = (type: string, payload: Record<string, unknown>) => {
    peer.postMessage(
      {
        protocol: PROTOCOL,
        channelToken: identity.channelToken,
        instanceId: identity.instanceId,
        sequence: ++sequence,
        type,
        payload,
      },
      identity.parentOrigin,
    );
  };
  const observations = new BrowserRunnerObservationBuffer(
    2_048,
    (protocolId) => post("controller.request-state", { protocol_id: protocolId }),
  );
  const receive = (event: MessageEvent<unknown>) => {
    if (
      disposed ||
      event.origin !== identity.parentOrigin ||
      event.source !== peer ||
      !event.data ||
      typeof event.data !== "object"
    ) return;
    const message = event.data as Record<string, unknown>;
    if (
      message.protocol !== PROTOCOL ||
      message.channelToken !== identity.channelToken ||
      message.instanceId !== identity.instanceId ||
      typeof message.sequence !== "number" ||
      message.sequence <= inboundSequence ||
      !message.payload ||
      typeof message.payload !== "object"
    ) return;
    inboundSequence = message.sequence;
    const payload = message.payload as Record<string, unknown>;
    if (message.type === "controller.configure") {
      const parsed = parseState(payload);
      if (!parsed) return;
      current = parsed;
      for (const listener of stateListeners) listener(current);
    } else if (message.type === "controller.observation") {
      const observation = parseObservation(payload.observation);
      if (!observation) return;
      observations.accept(observation);
    }
  };
  window.addEventListener("message", receive);
  post("controller.hello", { run_id: identity.runId });
  return {
    state: () => current,
    subscribeState(listener) {
      stateListeners.add(listener);
      listener(current);
      return () => stateListeners.delete(listener);
    },
    subscribeObservation(listener) {
      return observations.subscribe(listener);
    },
    dispatchOperation(protocolId, kind, payload) {
      if (
        disposed ||
        !current.ready ||
        !current.interact ||
        !current.protocols.includes(protocolId) ||
        payload.type !== kind
      ) return false;
      post("controller.operation", {
        protocol_id: protocolId,
        kind,
        payload,
      });
      return true;
    },
    requestSnapshot(protocolId) {
      if (
        disposed ||
        !current.ready ||
        !current.observe ||
        !current.protocols.includes(protocolId)
      ) return;
      observations.requestSnapshot(protocolId);
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      window.removeEventListener("message", receive);
      current = { ready: false };
      stateListeners.clear();
      observations.clear();
    },
  };
}

function parseIdentity(
  hash: string,
  allowedParentOrigins: readonly string[],
): ControllerIdentity {
  const params = new URLSearchParams(hash.replace(/^#/, ""));
  const parentOrigin = params.get("parent_origin") ?? "";
  const channelToken = params.get("channel_token") ?? "";
  const instanceId = params.get("instance_id") ?? "";
  const runId = params.get("run_id") ?? "";
  if (
    !allowedParentOrigins.includes(parentOrigin) ||
    !ID.test(channelToken) ||
    !ID.test(instanceId) ||
    !ID.test(runId)
  ) throw new Error("invalid_application_controller_identity");
  return { parentOrigin, channelToken, instanceId, runId };
}

function parseState(value: Record<string, unknown>): ApplicationControllerState | null {
  const actorPresentation = parseActorPresentation(value.actor_presentation);
  if (
    !ID.test(String(value.actor_id ?? "")) ||
    !ID.test(String(value.controller_session_id ?? "")) ||
    !Number.isInteger(value.controller_epoch) ||
    Number(value.controller_epoch) < 1 ||
    typeof value.observe !== "boolean" ||
    typeof value.interact !== "boolean" ||
    !Array.isArray(value.protocols) ||
    !value.protocols.every((item) => typeof item === "string") ||
    (value.actor_presentation !== undefined && !actorPresentation)
  ) return null;
  return {
    ready: true,
    actor_id: String(value.actor_id),
    controller_session_id: String(value.controller_session_id),
    controller_epoch: Number(value.controller_epoch),
    observe: value.observe,
    interact: value.interact,
    protocols: value.protocols,
    ...(actorPresentation
      ? { actor_presentation: actorPresentation }
      : {}),
  };
}

function parseActorPresentation(
  value: unknown,
): ApplicationControllerActorPresentation | null {
  if (value === undefined) return null;
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const presentation = value as Record<string, unknown>;
  if (
    typeof presentation.display_name !== "string" ||
    presentation.display_name.length > 80 ||
    (presentation.principal_id !== undefined &&
      (typeof presentation.principal_id !== "string" ||
        presentation.principal_id.length > 160))
  ) return null;
  return {
    display_name: presentation.display_name,
    ...(typeof presentation.principal_id === "string"
      ? { principal_id: presentation.principal_id }
      : {}),
  };
}

function parseObservation(value: unknown): BrowserRunnerStateObservation | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const observation = value as Record<string, unknown>;
  if (
    observation.type !== "STATE_OBSERVATION" ||
    !Number.isInteger(observation.run_seq) ||
    (typeof observation.protocol_id !== "undefined" &&
      typeof observation.protocol_id !== "string") ||
    (observation.state_mode !== undefined &&
      observation.state_mode !== "snapshot" &&
      observation.state_mode !== "delta") ||
    (typeof observation.state_revision !== "string" &&
      typeof observation.state_revision !== "number")
  ) return null;
  return observation as unknown as BrowserRunnerStateObservation;
}
