export const BROWSER_RUNNER_BRIDGE_VERSION = "0.3.0" as const;
export const BROWSER_RUNNER_COMPATIBLE_VERSIONS = ["0.1.2", "0.2.0", "0.3.0"] as const;
export type BrowserRunnerBridgeVersion =
  (typeof BROWSER_RUNNER_COMPATIBLE_VERSIONS)[number];
export const BROWSER_RUNNER_DATA_CHANNEL_LABEL =
  "ato.browser.control.v1" as const;
export const BROWSER_RUNNER_INPUT_PROFILE = "browser_dom" as const;

const ID = /^[A-Za-z0-9_-]{8,160}$/;
const MAX_MESSAGE_BYTES = 64 * 1024;
const MAX_DEDUPE_ENTRIES = 2_048;
export const BROWSER_RUNNER_AUTHORITY_REFRESH_INTERVAL_MS = 5_000;
export const BROWSER_RUNNER_AUTHORITY_MAX_STALENESS_MS = 15_000;
export const BROWSER_RUNNER_AUTHORITY_RETRY_INTERVAL_MS = 1_000;

export interface BrowserKeyboardEvent {
  type: "keyboard";
  kind: "key_down" | "key_up";
  code: string;
  modifiers: { alt: boolean; control: boolean; meta: boolean; shift: boolean };
}

export interface BrowserPointerEvent {
  type: "pointer";
  kind: "pointer_down" | "pointer_up" | "pointer_cancel" | "pointer_move";
  pointer_id: number;
  pointer_type: "mouse" | "pen";
  x_normalized: number;
  y_normalized: number;
  button: number;
  buttons: number;
}

export interface BrowserClickEvent {
  type: "click";
  x_normalized: number;
  y_normalized: number;
  button: number;
}

export interface BrowserScrollEvent {
  type: "scroll";
  x: number;
  y: number;
}

export type BrowserEvent =
  | BrowserKeyboardEvent
  | BrowserPointerEvent
  | BrowserClickEvent
  | BrowserScrollEvent;

export interface BrowserRunnerIdentity {
  activity_id: string;
  run_id: string;
  runner_instance_id: string;
}

export interface BrowserRunnerCapabilityClaims extends BrowserRunnerIdentity {
  actor_id: string;
  controller_session_id: string;
  controller_epoch: number;
  observe: boolean;
  interact: boolean;
  issued_at: string;
  expires_at: string;
}

export interface BrowserRunnerAttach extends BrowserRunnerIdentity {
  type: "ATTACH_ACTOR";
  capability: string;
  expected_origin: string;
}

export interface BrowserRunnerOperation {
  type: "OPERATION";
  operation_id: string;
  client_seq: number;
  logical_action_id?: string;
  sent_at?: number;
  actor_id?: string;
  protocol_id: string;
  kind: string;
  payload: RunnerProtocolPayload;
  /** Required by catalog-aware clients; old controllers remain compatible. */
  catalog_epoch?: number;
}

export interface BrowserRunnerStateRequest {
  type: "REQUEST_STATE";
  protocol_id: string;
}

export interface RunnerProtocolPayload {
  type: string;
}

/**
 * Application-owned semantics plugged into the Runner-authoritative delivery
 * path. The bridge owns Actor binding, ordering, deduplication and receipts;
 * an Adapter owns payload validation, application and state projection.
 */
export interface RunnerOperationDescriptor {
  /** Adapter-owned operation kind, carried as data rather than an MCP tool. */
  kind: string;
  description: string;
  input_schema: Record<string, unknown>;
}

export interface BrowserRunnerOperationCatalog {
  type: "OPERATION_CATALOG";
  catalog_epoch: number;
  operations: Array<RunnerOperationDescriptor & { protocol_id: string }>;
}

export interface RunnerProtocolAdapter {
  readonly protocol_id: string;
  readonly operations?: readonly RunnerOperationDescriptor[];
  validate(kind: string, payload: unknown): void;
  apply(
    payload: RunnerProtocolPayload,
    authority: BrowserRunnerCapabilityClaims,
  ): void | Promise<void>;
  projectState?: () => BrowserRunnerStateProjection;
  projectSnapshotFor?: (
    observer: BrowserRunnerCapabilityClaims,
  ) => BrowserRunnerStateProjection | undefined;
  projectAppliedState?: (
    payload: RunnerProtocolPayload,
    authority: BrowserRunnerCapabilityClaims,
  ) => BrowserRunnerStateProjection | undefined;
  observesProjection?: (
    projection: BrowserRunnerStateProjection,
    observer: BrowserRunnerCapabilityClaims,
  ) => boolean;
  actorAttached?: (authority: BrowserRunnerCapabilityClaims) => void;
  actorDetached?: (
    authority: BrowserRunnerCapabilityClaims,
  ) => BrowserRunnerStateProjection | undefined;
}

export interface BrowserRunnerAck {
  type: "ACK";
  operation_id: string;
  actor_id: string;
  run_seq: number;
  client_seq?: number;
  controller_session_id?: string;
  logical_action_id?: string;
  protocol_id?: string;
  kind?: string;
  sent_at?: number;
  received_at?: number;
  applied_at?: number;
  status: "applied";
}

export interface BrowserRunnerStateObservation {
  type: "STATE_OBSERVATION";
  run_seq: number;
  protocol_id?: string;
  state_mode?: "snapshot" | "delta";
  state_revision: string | number;
  state: unknown;
}

export interface BrowserRunnerStateProjection {
  revision: string | number;
  summary: unknown;
}

export interface BrowserRunnerConnection {
  readonly id: string;
  send(message: BrowserRunnerWireMessage): void;
  close(reason: string): void;
}

export interface BrowserRunnerDuplexConnection extends BrowserRunnerConnection {
  start(
    onMessage: (message: unknown) => void,
    onClose: () => void,
    onOpen: () => void,
  ): void;
}

export interface BrowserRunnerHello extends BrowserRunnerIdentity {
  type: "BRIDGE_HELLO";
  protocol: "ato.activity-experience@1";
  interaction_protocol: "ato.browser@1";
  runtime: "browser_document";
  bridge_version: BrowserRunnerBridgeVersion;
  capabilities: BrowserRunnerBridge["capabilities"];
  runner_nonce: string;
}

export type BrowserRunnerOutboundMessage =
  | {
      type: "ACTOR_ATTACHED";
      actor_id: string;
      controller_session_id: string;
      controller_epoch: number;
      observe: boolean;
      interact: boolean;
    }
  | BrowserRunnerAck
  | {
      type: "APPLIED_RECEIPT";
      operation_id: string;
      actor_id: string;
      run_seq: number;
      status: "applied";
      client_seq: number;
      controller_session_id: string;
      logical_action_id: string;
      protocol_id: string;
      kind: string;
      sent_at: number;
      received_at: number;
      applied_at: number;
    }
  | BrowserRunnerStateObservation
  | BrowserRunnerOperationCatalog
  | {
      type: "PROTOCOL_CAPABILITIES";
      interaction_protocols: readonly string[];
    }
  | {
      type: "REJECT";
      operation_id?: string;
      code: BrowserRunnerRejectCode;
    }
  | {
      type: "RUNNER_UNAVAILABLE";
      reason: string;
    };

export type BrowserRunnerWireMessage =
  BrowserRunnerHello | BrowserRunnerOutboundMessage;

export type BrowserRunnerRejectCode =
  | "invalid_message"
  | "identity_mismatch"
  | "origin_mismatch"
  | "capability_rejected"
  | "actor_spoof"
  | "interaction_denied"
  | "unsupported_protocol"
  | "stale_client_sequence"
  | "stale_operation_catalog"
  | "operation_id_conflict"
  | "operation_failed";

export interface BrowserRunnerBridgeOptions extends BrowserRunnerIdentity {
  expected_origin: string;
  validateCapability: (
    capability: string,
    expected: BrowserRunnerIdentity,
  ) => Promise<BrowserRunnerCapabilityClaims>;
  applyOperation: (
    event: BrowserEvent,
    authority: BrowserRunnerCapabilityClaims,
  ) => void | Promise<void>;
  stateProvider?: () => BrowserRunnerStateProjection;
  protocolAdapters?: readonly RunnerProtocolAdapter[];
  now?: () => number;
  authorityRefreshIntervalMs?: number;
  authorityMaxStalenessMs?: number;
  authorityRetryIntervalMs?: number;
}

interface AttachedConnection {
  transport: BrowserRunnerConnection;
  capability: string;
  authority: BrowserRunnerCapabilityClaims;
  lastClientSequence: number;
  authorityValidUntil: number;
  refreshTimer: ReturnType<typeof setTimeout> | null;
  refreshInFlight: Promise<void> | null;
}

interface AcceptedOperation {
  fingerprint: string;
  ack: BrowserRunnerAck;
  observation?: BrowserRunnerStateObservation;
}

/**
 * Runner-authoritative Browser document bridge.
 *
 * Actor identity is bound once during attachment. Operation payload identity is
 * never authoritative. All connections share one apply chain and one run_seq.
 */
export class BrowserRunnerBridge {
  private readonly connections = new Map<string, AttachedConnection>();
  private readonly accepted = new Map<string, AcceptedOperation>();
  private readonly latestControllerEpochs = new Map<string, number>();
  private applyChain: Promise<void> = Promise.resolve();
  private runSequence = 0;
  private catalogEpoch = 0;
  private readonly operationCatalogs = new Map<string, RunnerOperationDescriptor[]>();
  private disposed = false;
  private stateProvider?: () => BrowserRunnerStateProjection;
  private readonly protocolAdapters = new Map<string, RunnerProtocolAdapter>();
  private readonly authorityRefreshIntervalMs: number;
  private readonly authorityMaxStalenessMs: number;
  private readonly authorityRetryIntervalMs: number;
  private readonly pendingLifecycleProjections: Array<{
    adapter: RunnerProtocolAdapter;
    projection: BrowserRunnerStateProjection;
  }> = [];
  private observationDeliveryDepth = 0;
  private publishingLifecycle = false;

  constructor(private readonly options: BrowserRunnerBridgeOptions) {
    validateIdentity(options);
    if (normalizeOrigin(options.expected_origin) !== options.expected_origin) {
      throw new TypeError("expected_origin must be an exact HTTPS origin");
    }
    this.authorityRefreshIntervalMs = positiveDuration(
      options.authorityRefreshIntervalMs,
      BROWSER_RUNNER_AUTHORITY_REFRESH_INTERVAL_MS,
    );
    this.authorityMaxStalenessMs = positiveDuration(
      options.authorityMaxStalenessMs,
      BROWSER_RUNNER_AUTHORITY_MAX_STALENESS_MS,
    );
    this.authorityRetryIntervalMs = positiveDuration(
      options.authorityRetryIntervalMs,
      BROWSER_RUNNER_AUTHORITY_RETRY_INTERVAL_MS,
    );
    this.stateProvider = options.stateProvider;
    this.registerProtocolAdapter({
      protocol_id: "ato.browser@1",
      validate: (_kind, payload) => validateBrowserEvent(payload),
      apply: (payload, authority) =>
        options.applyOperation(payload as unknown as BrowserEvent, authority),
    });
    for (const adapter of options.protocolAdapters ?? []) {
      this.registerProtocolAdapter(adapter);
    }
  }

  get capabilities(): Readonly<{
    protocol: "ato.activity-experience@1";
    interaction_protocol: "ato.browser@1";
    bridge_version: typeof BROWSER_RUNNER_BRIDGE_VERSION;
    input_profile: typeof BROWSER_RUNNER_INPUT_PROFILE;
    trusted_input: false;
    remote_multi_actor: true;
    state_observation: boolean;
    interaction_protocols: readonly string[];
  }> {
    return Object.freeze({
      protocol: "ato.activity-experience@1",
      interaction_protocol: "ato.browser@1",
      bridge_version: BROWSER_RUNNER_BRIDGE_VERSION,
      input_profile: BROWSER_RUNNER_INPUT_PROFILE,
      trusted_input: false,
      remote_multi_actor: true,
      state_observation:
        Boolean(this.stateProvider) ||
        [...this.protocolAdapters.values()].some(
          (adapter) =>
            Boolean(adapter.projectState) || Boolean(adapter.projectSnapshotFor),
        ),
      interaction_protocols: Object.freeze([...this.protocolAdapters.keys()]),
    });
  }

  identity(): BrowserRunnerIdentity {
    return {
      activity_id: this.options.activity_id,
      run_id: this.options.run_id,
      runner_instance_id: this.options.runner_instance_id,
    };
  }

  registerStateProvider(
    provider: () => BrowserRunnerStateProjection,
  ): () => void {
    if (this.disposed) throw new Error("runner_unavailable");
    this.stateProvider = provider;
    return () => {
      if (this.stateProvider === provider) this.stateProvider = undefined;
    };
  }

  registerProtocolAdapter(adapter: RunnerProtocolAdapter): () => void {
    if (this.disposed) throw new Error("runner_unavailable");
    validateProtocolAdapter(adapter);
    if (this.protocolAdapters.has(adapter.protocol_id)) {
      throw new Error(`protocol_already_registered:${adapter.protocol_id}`);
    }
    const operations = snapshotOperationDescriptors(adapter.operations ?? []);
    const aggregate = [...this.operationCatalogs].flatMap(([protocol_id, entries]) => entries.map(entry => ({ ...entry, protocol_id }))).concat(operations.map(entry => ({ ...entry, protocol_id: adapter.protocol_id })));
    if (new TextEncoder().encode(JSON.stringify(aggregate)).byteLength > 48 * 1024) {
      throw new TypeError("operation catalog too large");
    }
    this.protocolAdapters.set(adapter.protocol_id, adapter);
    this.operationCatalogs.set(adapter.protocol_id, operations);
    this.catalogEpoch += 1;
    if (this.connections.size > 0) {
      this.broadcast({
        type: "PROTOCOL_CAPABILITIES",
        interaction_protocols: [...this.protocolAdapters.keys()],
      });
      this.broadcastProtocolSnapshots(adapter, this.runSequence);
    }
    return () => {
      if (this.protocolAdapters.get(adapter.protocol_id) === adapter) {
        this.protocolAdapters.delete(adapter.protocol_id);
        this.operationCatalogs.delete(adapter.protocol_id);
        this.catalogEpoch += 1;
        if (this.connections.size > 0) {
          this.broadcast({
            type: "PROTOCOL_CAPABILITIES",
            interaction_protocols: [...this.protocolAdapters.keys()],
          });
        }
      }
    };
  }

  async attach(
    transport: BrowserRunnerConnection,
    attach: BrowserRunnerAttach,
  ): Promise<boolean> {
    if (this.disposed || this.connections.has(transport.id)) {
      transport.close("runner_unavailable");
      return false;
    }
    try {
      validateAttach(attach, this.identity(), this.options.expected_origin);
      const authority = await this.options.validateCapability(
        attach.capability,
        this.identity(),
      );
      validateAuthority(
        authority,
        this.identity(),
        this.options.now?.() ?? Date.now(),
      );
      const latestEpoch =
        this.latestControllerEpochs.get(authority.controller_session_id) ?? 0;
      if (authority.controller_epoch < latestEpoch) {
        throw new Error("capability_rejected");
      }
      if (authority.controller_epoch > latestEpoch) {
        this.latestControllerEpochs.set(
          authority.controller_session_id,
          authority.controller_epoch,
        );
        this.fenceOlderControllerEpochs(authority);
      }
      const connection: AttachedConnection = {
        transport,
        capability: attach.capability,
        authority,
        lastClientSequence: 0,
        authorityValidUntil: this.authorityValidUntil(authority),
        refreshTimer: null,
        refreshInFlight: null,
      };
      this.connections.set(transport.id, connection);
      transport.send({
        type: "ACTOR_ATTACHED",
        actor_id: authority.actor_id,
        controller_session_id: authority.controller_session_id,
        controller_epoch: authority.controller_epoch,
        observe: authority.observe,
        interact: authority.interact,
      });
      for (const adapter of this.protocolAdapters.values()) {
        adapter.actorAttached?.(authority);
      }
      if (authority.observe) this.sendInitialState(connection);
      this.broadcastProtocolStates(transport.id);
      this.scheduleAuthorityRefresh(connection);
      markBrowserRunner("runner_ready_at", {
        actor_id: authority.actor_id,
        connection_id: transport.id,
      });
      return true;
    } catch (error) {
      transport.send({
        type: "REJECT",
        code: rejectCode(error, "capability_rejected"),
      });
      transport.close("attachment_rejected");
      return false;
    }
  }

  /**
   * Refreshes connection authority outside the operation apply chain. A
   * Coordinator outage never stalls another Actor's already-authorized input;
   * the cached authority instead expires at its bounded staleness deadline.
   */
  async refreshAuthorities(): Promise<void> {
    await Promise.all(
      [...this.connections.values()].map((connection) =>
        this.refreshAuthority(connection),
      ),
    );
  }

  /** Applies a server-pushed Controller Session epoch fence synchronously. */
  invalidateControllerSession(
    controllerSessionId: string,
    minimumValidEpoch: number,
  ): void {
    if (
      !ID.test(controllerSessionId) ||
      !Number.isSafeInteger(minimumValidEpoch) ||
      minimumValidEpoch <= 0
    ) {
      throw new TypeError("invalid_controller_epoch_fence");
    }
    const latest = this.latestControllerEpochs.get(controllerSessionId) ?? 0;
    if (minimumValidEpoch <= latest) return;
    this.latestControllerEpochs.set(controllerSessionId, minimumValidEpoch);
    for (const connection of [...this.connections.values()]) {
      if (
        connection.authority.controller_session_id === controllerSessionId &&
        connection.authority.controller_epoch < minimumValidEpoch
      ) {
        this.deactivateConnection(connection, "controller_epoch_fenced");
      }
    }
  }

  receive(connectionId: string, value: unknown): Promise<void> {
    const connection = this.connections.get(connectionId);
    if (!connection || this.disposed) return Promise.resolve();
    if ((value as { type?: unknown } | null)?.type === "REQUEST_OPERATIONS") {
      this.applyChain = this.applyChain.then(
        () => this.receiveOperationCatalogRequest(connection, value),
        () => this.receiveOperationCatalogRequest(connection, value),
      );
      return this.applyChain;
    }
    if ((value as { type?: unknown } | null)?.type === "REQUEST_STATE") {
      this.applyChain = this.applyChain.then(
        () => this.receiveStateRequest(connection, value),
        () => this.receiveStateRequest(connection, value),
      );
      return this.applyChain;
    }
    const operationId = operationIdFrom(value);
    let operation: BrowserRunnerOperation;
    try {
      operation = parseOperation(value);
    } catch {
      connection.transport.send({
        type: "REJECT",
        ...(operationId ? { operation_id: operationId } : {}),
        code: "invalid_message",
      });
      return Promise.resolve();
    }
    const receivedAt = epochNow();
    markBrowserRunner("operation_received_at", {
      connection_id: connectionId,
      operation_id: operation.operation_id,
    });

    this.applyChain = this.applyChain.then(
      () => this.apply(connection, operation, receivedAt),
      () => this.apply(connection, operation, receivedAt),
    );
    return this.applyChain;
  }

  serve(
    transport: BrowserRunnerDuplexConnection,
    runnerNonce = createRunnerNonce(),
  ): void {
    let attached = false;
    transport.start(
      (message) => {
        if (!attached) {
          void this.attach(transport, message as BrowserRunnerAttach).then(
            (accepted) => {
              attached = accepted;
            },
          );
          return;
        }
        void this.receive(transport.id, message);
      },
      () => this.detach(transport.id),
      () => {
        markBrowserRunner("bridge_hello_at", this.identity());
        transport.send({
          type: "BRIDGE_HELLO",
          protocol: "ato.activity-experience@1",
          interaction_protocol: "ato.browser@1",
          runtime: "browser_document",
          bridge_version: BROWSER_RUNNER_BRIDGE_VERSION,
          capabilities: this.capabilities,
          runner_nonce: runnerNonce,
          ...this.identity(),
        });
      },
    );
  }

  detach(connectionId: string, reason = "peer_disconnected"): void {
    const connection = this.connections.get(connectionId);
    if (!connection) return;
    this.deactivateConnection(connection, reason);
  }

  dispose(reason = "runner_host_left"): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const connection of this.connections.values()) {
      if (connection.refreshTimer) clearTimeout(connection.refreshTimer);
      connection.refreshTimer = null;
      connection.transport.send({ type: "RUNNER_UNAVAILABLE", reason });
      connection.transport.close(reason);
    }
    this.connections.clear();
  }

  private async apply(
    connection: AttachedConnection,
    operation: BrowserRunnerOperation,
    receivedAt: number,
  ): Promise<void> {
    const { transport } = connection;
    if (this.connections.get(transport.id) !== connection) return;
    const authority = this.activeAuthority(connection);
    if (!authority) {
      this.reject(transport, operation.operation_id, "capability_rejected");
      this.detach(transport.id, "capability_rejected");
      return;
    }
    if (operation.actor_id && operation.actor_id !== authority.actor_id) {
      this.reject(transport, operation.operation_id, "actor_spoof");
      return;
    }
    if (!authority.interact) {
      this.reject(transport, operation.operation_id, "interaction_denied");
      return;
    }

    const fingerprint = operationFingerprint(operation, authority.actor_id);
    const duplicate = this.accepted.get(operation.operation_id);
    if (duplicate) {
      if (duplicate.fingerprint !== fingerprint) {
        this.reject(transport, operation.operation_id, "operation_id_conflict");
        return;
      }
      transport.send(duplicate.ack);
      if (duplicate.observation && authority.observe) {
        transport.send(duplicate.observation);
      }
      return;
    }
    if (operation.client_seq <= connection.lastClientSequence) {
      this.reject(transport, operation.operation_id, "stale_client_sequence");
      return;
    }

    if (operation.catalog_epoch !== undefined && operation.catalog_epoch !== this.catalogEpoch) {
      this.reject(transport, operation.operation_id, "stale_operation_catalog");
      return;
    }
    const adapter = this.protocolAdapters.get(operation.protocol_id);
    if (!adapter) {
      this.reject(transport, operation.operation_id, "unsupported_protocol");
      return;
    }
    try {
      adapter.validate(operation.kind, operation.payload);
    } catch {
      this.reject(transport, operation.operation_id, "invalid_message");
      return;
    }
    try {
      await adapter.apply(operation.payload, authority);
    } catch {
      this.reject(transport, operation.operation_id, "operation_failed");
      return;
    }

    connection.lastClientSequence = operation.client_seq;
    const runSeq = ++this.runSequence;
    const ack: BrowserRunnerAck = {
      type: "ACK",
      operation_id: operation.operation_id,
      actor_id: authority.actor_id,
      run_seq: runSeq,
      client_seq: operation.client_seq,
      controller_session_id: authority.controller_session_id,
      logical_action_id: operation.logical_action_id ?? operation.operation_id,
      protocol_id: operation.protocol_id,
      kind: operation.kind,
      sent_at: operation.sent_at ?? receivedAt,
      received_at: receivedAt,
      applied_at: epochNow(),
      status: "applied",
    };
    markBrowserRunner("operation_applied_at", {
      actor_id: authority.actor_id,
      operation_id: operation.operation_id,
      run_seq: runSeq,
    });
    const appliedAdapter = this.protocolAdapters.get(operation.protocol_id);
    let projection: BrowserRunnerStateProjection | undefined;
    try {
      projection = appliedAdapter?.projectAppliedState
        ? appliedAdapter.projectAppliedState(operation.payload, authority)
        : appliedAdapter && !appliedAdapter.projectSnapshotFor
          ? this.projectProtocolState(appliedAdapter)
          : undefined;
    } catch {
      projection = undefined;
    }
    const observation = projection
      ? {
          type: "STATE_OBSERVATION" as const,
          run_seq: runSeq,
          protocol_id: operation.protocol_id,
          state_mode: appliedAdapter?.projectAppliedState
            ? ("delta" as const)
            : ("snapshot" as const),
          state_revision: projection.revision,
          state: projection.summary,
        }
      : undefined;
    this.remember(operation.operation_id, { fingerprint, ack, observation });
    transport.send(ack);
    if (observation && appliedAdapter) {
      this.broadcastObservation(appliedAdapter, projection!, observation);
    } else if (appliedAdapter?.projectSnapshotFor) {
      this.broadcastProtocolSnapshots(appliedAdapter, runSeq);
    }
    this.broadcast({
      type: "APPLIED_RECEIPT",
      operation_id: ack.operation_id,
      actor_id: ack.actor_id,
      run_seq: ack.run_seq,
      status: ack.status,
      client_seq: ack.client_seq!,
      controller_session_id: ack.controller_session_id!,
      logical_action_id: ack.logical_action_id!,
      protocol_id: ack.protocol_id!,
      kind: ack.kind!,
      sent_at: ack.sent_at!,
      received_at: ack.received_at!,
      applied_at: ack.applied_at!,
    });
  }

  private remember(operationId: string, accepted: AcceptedOperation): void {
    this.accepted.set(operationId, accepted);
    if (this.accepted.size <= MAX_DEDUPE_ENTRIES) return;
    const oldest = this.accepted.keys().next().value as string | undefined;
    if (oldest) this.accepted.delete(oldest);
  }

  private fenceOlderControllerEpochs(
    authority: BrowserRunnerCapabilityClaims,
    exceptConnectionId?: string,
  ): void {
    for (const [connectionId, connection] of [...this.connections]) {
      if (
        connectionId !== exceptConnectionId &&
        connection.authority.controller_session_id ===
          authority.controller_session_id &&
        connection.authority.controller_epoch < authority.controller_epoch
      ) {
        connection.transport.send({
          type: "REJECT",
          code: "capability_rejected",
        });
        this.deactivateConnection(connection, "controller_epoch_fenced");
      }
    }
  }

  private receiveOperationCatalogRequest(connection: AttachedConnection, value: unknown): void {
    if (this.connections.get(connection.transport.id) !== connection || this.disposed) return;
    const authority = this.activeAuthority(connection);
    if (!authority?.observe || !value || typeof value !== "object" ||
        Array.isArray(value) || Object.keys(value).length !== 1) {
      connection.transport.send({ type: "REJECT", code: "invalid_message" });
      if (!authority) this.deactivateConnection(connection, "authority_expired");
      return;
    }
    // Snapshot on registration, clone on delivery: page-owned objects and a
    // transport receiver cannot mutate the catalog behind its epoch.
    const operations = [...this.operationCatalogs].flatMap(([protocol_id, descriptors]) =>
      descriptors.map(descriptor => ({ ...descriptor, protocol_id })),
    );
    connection.transport.send({ type: "OPERATION_CATALOG", catalog_epoch: this.catalogEpoch,
      operations: JSON.parse(JSON.stringify(operations)) as BrowserRunnerOperationCatalog["operations"] });
  }

  private receiveStateRequest(
    connection: AttachedConnection,
    value: unknown,
  ): void {
    if (this.connections.get(connection.transport.id) !== connection) return;
    const request = parseStateRequest(value);
    const authority = this.activeAuthority(connection);
    if (!request || !authority || !authority.observe) {
      connection.transport.send({ type: "REJECT", code: "invalid_message" });
      if (!authority) this.deactivateConnection(connection, "authority_expired");
      return;
    }
    const adapter = this.protocolAdapters.get(request.protocol_id);
    if (!adapter) {
      connection.transport.send({ type: "REJECT", code: "unsupported_protocol" });
      return;
    }
    this.sendProtocolSnapshot(connection, adapter, authority);
  }

  private sendInitialState(connection: AttachedConnection): void {
    const observer = this.activeAuthority(connection);
    if (!observer?.observe) return;
    for (const adapter of this.protocolAdapters.values()) {
      this.sendProtocolSnapshot(connection, adapter, observer);
    }
  }

  private sendProtocolSnapshot(
    connection: AttachedConnection,
    adapter: RunnerProtocolAdapter,
    observer: BrowserRunnerCapabilityClaims,
    runSeq = this.runSequence,
  ): void {
    let projection: BrowserRunnerStateProjection | undefined;
    try {
      projection = this.projectProtocolState(adapter, observer);
    } catch {
      projection = undefined;
    }
    if (!projection) return;
    connection.transport.send({
      type: "STATE_OBSERVATION",
      run_seq: runSeq,
      protocol_id: adapter.protocol_id,
      state_mode: "snapshot",
      state_revision: projection.revision,
      state: projection.summary,
    });
  }

  private broadcastProtocolStates(exceptConnectionId?: string): void {
    this.observationDeliveryDepth += 1;
    try {
      for (const [connectionId, connection] of [...this.connections]) {
        const observer = this.activeAuthority(connection);
        if (!observer) {
          this.deactivateConnection(connection, "authority_expired");
          continue;
        }
        if (connectionId === exceptConnectionId || !observer.observe) continue;
        for (const adapter of this.protocolAdapters.values()) {
          this.sendProtocolSnapshot(connection, adapter, observer);
        }
      }
    } finally {
      this.observationDeliveryDepth -= 1;
      this.flushLifecycleProjections();
    }
  }

  private broadcastProtocolSnapshots(
    adapter: RunnerProtocolAdapter,
    runSeq: number,
  ): void {
    this.observationDeliveryDepth += 1;
    try {
      for (const connection of [...this.connections.values()]) {
        const observer = this.activeAuthority(connection);
        if (!observer) {
          this.deactivateConnection(connection, "authority_expired");
          continue;
        }
        if (observer.observe) {
          this.sendProtocolSnapshot(connection, adapter, observer, runSeq);
        }
      }
    } finally {
      this.observationDeliveryDepth -= 1;
      this.flushLifecycleProjections();
    }
  }

  private projectProtocolState(
    adapter: RunnerProtocolAdapter,
    observer?: BrowserRunnerCapabilityClaims,
  ): BrowserRunnerStateProjection | undefined {
    if (adapter.protocol_id === "ato.browser@1" && this.stateProvider) {
      return this.stateProvider();
    }
    return observer && adapter.projectSnapshotFor
      ? adapter.projectSnapshotFor(observer)
      : adapter.projectState?.();
  }

  private broadcastObservation(
    adapter: RunnerProtocolAdapter,
    projection: BrowserRunnerStateProjection,
    observation: BrowserRunnerStateObservation,
  ): void {
    this.observationDeliveryDepth += 1;
    try {
      for (const connection of [...this.connections.values()]) {
        const observer = this.activeAuthority(connection);
        if (!observer) {
          this.deactivateConnection(connection, "authority_expired");
          continue;
        }
        if (
          observer.observe &&
          (!adapter.observesProjection ||
            adapter.observesProjection(projection, observer))
        ) {
          connection.transport.send(observation);
        }
      }
    } finally {
      this.observationDeliveryDepth -= 1;
      this.flushLifecycleProjections();
    }
  }

  private broadcast(
    message: BrowserRunnerOutboundMessage,
    observersOnly = false,
  ): void {
    for (const connection of [...this.connections.values()]) {
      const authority = this.activeAuthority(connection);
      if (!authority) {
        this.deactivateConnection(connection, "authority_expired");
        continue;
      }
      if (!observersOnly || authority.observe) {
        connection.transport.send(message);
      }
    }
  }

  private activeAuthority(
    connection: AttachedConnection,
  ): BrowserRunnerCapabilityClaims | null {
    const now = this.options.now?.() ?? Date.now();
    const expiresAt = Date.parse(connection.authority.expires_at);
    const latestEpoch = this.latestControllerEpochs.get(
      connection.authority.controller_session_id,
    );
    return this.connections.get(connection.transport.id) === connection &&
      Number.isFinite(expiresAt) &&
      expiresAt > now &&
      connection.authorityValidUntil > now &&
      latestEpoch === connection.authority.controller_epoch
      ? connection.authority
      : null;
  }

  private authorityValidUntil(authority: BrowserRunnerCapabilityClaims): number {
    const now = this.options.now?.() ?? Date.now();
    return Math.min(
      Date.parse(authority.expires_at),
      now + this.authorityMaxStalenessMs,
    );
  }

  private scheduleAuthorityRefresh(
    connection: AttachedConnection,
    retry = false,
  ): void {
    if (
      this.disposed ||
      this.connections.get(connection.transport.id) !== connection
    ) return;
    if (connection.refreshTimer) clearTimeout(connection.refreshTimer);
    const now = this.options.now?.() ?? Date.now();
    const delay = Math.max(
      1,
      Math.min(
        retry
          ? this.authorityRetryIntervalMs
          : this.authorityRefreshIntervalMs,
        connection.authorityValidUntil - now,
        Date.parse(connection.authority.expires_at) - now,
      ),
    );
    connection.refreshTimer = setTimeout(() => {
      connection.refreshTimer = null;
      void this.refreshAuthority(connection);
    }, delay);
    const timer = connection.refreshTimer as ReturnType<typeof setTimeout> & {
      unref?: () => void;
    };
    timer.unref?.();
  }

  private refreshAuthority(connection: AttachedConnection): Promise<void> {
    if (
      this.disposed ||
      this.connections.get(connection.transport.id) !== connection
    ) return Promise.resolve();
    if (connection.refreshInFlight) return connection.refreshInFlight;
    const refresh = Promise.resolve()
      .then(() =>
        this.options.validateCapability(connection.capability, this.identity()),
      )
      .then((authority) => {
        if (this.connections.get(connection.transport.id) !== connection) return;
        const now = this.options.now?.() ?? Date.now();
        validateAuthority(authority, this.identity(), now);
        if (
          authority.actor_id !== connection.authority.actor_id ||
          authority.controller_session_id !==
            connection.authority.controller_session_id
        ) {
          throw new Error("capability_rejected");
        }
        const latestEpoch =
          this.latestControllerEpochs.get(authority.controller_session_id) ?? 0;
        if (authority.controller_epoch < latestEpoch) {
          throw new Error("capability_rejected");
        }
        connection.authority = authority;
        connection.authorityValidUntil = this.authorityValidUntil(authority);
        if (authority.controller_epoch > latestEpoch) {
          this.latestControllerEpochs.set(
            authority.controller_session_id,
            authority.controller_epoch,
          );
          this.fenceOlderControllerEpochs(authority, connection.transport.id);
        }
        this.scheduleAuthorityRefresh(connection);
      })
      .catch(() => {
        if (this.connections.get(connection.transport.id) !== connection) return;
        const now = this.options.now?.() ?? Date.now();
        if (
          now >= connection.authorityValidUntil ||
          now >= Date.parse(connection.authority.expires_at)
        ) {
          this.deactivateConnection(connection, "authority_refresh_expired");
        } else {
          this.scheduleAuthorityRefresh(connection, true);
        }
      })
      .finally(() => {
        if (connection.refreshInFlight === refresh) {
          connection.refreshInFlight = null;
        }
      });
    connection.refreshInFlight = refresh;
    return refresh;
  }

  private deactivateConnection(
    connection: AttachedConnection,
    reason: string,
  ): void {
    if (this.connections.get(connection.transport.id) !== connection) return;
    this.connections.delete(connection.transport.id);
    if (connection.refreshTimer) clearTimeout(connection.refreshTimer);
    connection.refreshTimer = null;
    const lifecycleProjections: Array<{
      adapter: RunnerProtocolAdapter;
      projection: BrowserRunnerStateProjection;
    }> = [];
    for (const adapter of this.protocolAdapters.values()) {
      const projection = adapter.actorDetached?.(connection.authority);
      if (projection) lifecycleProjections.push({ adapter, projection });
    }
    connection.transport.close(reason);
    this.pendingLifecycleProjections.push(...lifecycleProjections);
    this.flushLifecycleProjections();
  }

  private flushLifecycleProjections(): void {
    if (
      this.publishingLifecycle ||
      this.observationDeliveryDepth > 0 ||
      this.pendingLifecycleProjections.length === 0
    ) return;
    this.publishingLifecycle = true;
    try {
      while (this.pendingLifecycleProjections.length > 0) {
        const current = this.pendingLifecycleProjections.splice(0);
        const runSeq = ++this.runSequence;
        for (const { adapter, projection } of current) {
          this.broadcastObservation(adapter, projection, {
            type: "STATE_OBSERVATION",
            run_seq: runSeq,
            protocol_id: adapter.protocol_id,
            state_mode: "delta",
            state_revision: projection.revision,
            state: projection.summary,
          });
        }
      }
    } finally {
      this.publishingLifecycle = false;
    }
  }

  private reject(
    transport: BrowserRunnerConnection,
    operationId: string,
    code: BrowserRunnerRejectCode,
  ): void {
    transport.send({ type: "REJECT", operation_id: operationId, code });
  }
}

function markBrowserRunner(name: string, detail: object): void {
  try {
    performance.mark(name, { detail });
  } catch {
    // Metrics are evidence only and never participate in Runner authority.
  }
}

export class MessagePortRunnerConnection implements BrowserRunnerConnection {
  constructor(
    readonly id: string,
    private readonly port: MessagePort,
  ) {}

  send(message: BrowserRunnerWireMessage): void {
    this.port.postMessage(message);
  }

  start(
    onMessage: (message: unknown) => void,
    onClose: () => void,
    onOpen: () => void,
  ): void {
    this.port.addEventListener("message", (event) => onMessage(event.data));
    this.port.addEventListener("messageerror", onClose, { once: true });
    this.port.start();
    onOpen();
  }

  close(): void {
    this.port.close();
  }
}

export class DataChannelRunnerConnection implements BrowserRunnerConnection {
  constructor(
    readonly id: string,
    private readonly channel: RTCDataChannel,
  ) {
    if (
      channel.label !== BROWSER_RUNNER_DATA_CHANNEL_LABEL ||
      channel.ordered !== true
    ) {
      throw new TypeError("invalid Browser Runner DataChannel");
    }
  }

  send(message: BrowserRunnerWireMessage): void {
    if (this.channel.readyState === "open") {
      this.channel.send(JSON.stringify(message));
    }
  }

  start(
    onMessage: (message: unknown) => void,
    onClose: () => void,
    onOpen: () => void,
  ): void {
    this.channel.addEventListener("message", (event) => {
      if (typeof event.data !== "string") return onMessage(null);
      try {
        onMessage(JSON.parse(event.data));
      } catch {
        onMessage(null);
      }
    });
    this.channel.addEventListener("close", onClose, { once: true });
    this.channel.addEventListener("error", onClose, { once: true });
    if (this.channel.readyState === "open") onOpen();
    else this.channel.addEventListener("open", onOpen, { once: true });
  }

  close(): void {
    this.channel.close();
  }
}

function validateAttach(
  attach: BrowserRunnerAttach,
  expected: BrowserRunnerIdentity,
  expectedOrigin: string,
): void {
  if (!attach || attach.type !== "ATTACH_ACTOR")
    throw new Error("invalid_message");
  if (attach.expected_origin !== expectedOrigin)
    throw new Error("origin_mismatch");
  if (
    attach.activity_id !== expected.activity_id ||
    attach.run_id !== expected.run_id ||
    attach.runner_instance_id !== expected.runner_instance_id
  ) {
    throw new Error("identity_mismatch");
  }
  if (typeof attach.capability !== "string" || attach.capability.length < 32) {
    throw new Error("capability_rejected");
  }
}

function validateAuthority(
  authority: BrowserRunnerCapabilityClaims,
  expected: BrowserRunnerIdentity,
  now: number,
): void {
  validateIdentity(authority);
  for (const value of [authority.actor_id, authority.controller_session_id]) {
    if (!ID.test(value)) throw new Error("capability_rejected");
  }
  if (
    authority.activity_id !== expected.activity_id ||
    authority.run_id !== expected.run_id ||
    authority.runner_instance_id !== expected.runner_instance_id
  ) {
    throw new Error("identity_mismatch");
  }
  if (
    !Number.isSafeInteger(authority.controller_epoch) ||
    authority.controller_epoch <= 0
  ) {
    throw new Error("capability_rejected");
  }
  const issuedAt = Date.parse(authority.issued_at);
  const expiresAt = Date.parse(authority.expires_at);
  if (
    !Number.isFinite(issuedAt) ||
    !Number.isFinite(expiresAt) ||
    issuedAt > now + 30_000 ||
    expiresAt <= now
  ) {
    throw new Error("capability_rejected");
  }
}

function positiveDuration(value: number | undefined, fallback: number): number {
  if (value === undefined) return fallback;
  if (!Number.isFinite(value) || value <= 0) {
    throw new TypeError("authority refresh durations must be positive");
  }
  return value;
}

function validateIdentity(identity: BrowserRunnerIdentity): void {
  for (const value of [
    identity.activity_id,
    identity.run_id,
    identity.runner_instance_id,
  ]) {
    if (!ID.test(value)) throw new TypeError("invalid Browser Runner identity");
  }
}

function parseOperation(value: unknown): BrowserRunnerOperation {
  const catalogEpoch = (value as { catalog_epoch?: unknown } | null)?.catalog_epoch;
  if (catalogEpoch !== undefined && (!Number.isSafeInteger(catalogEpoch) || Number(catalogEpoch) <= 0)) {
    throw new TypeError("invalid operation catalog epoch");
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("invalid_message");
  }
  const operation = value as Record<string, unknown>;
  if (
    operation.type !== "OPERATION" ||
    typeof operation.operation_id !== "string" ||
    !ID.test(operation.operation_id) ||
    !Number.isSafeInteger(operation.client_seq) ||
    (operation.client_seq as number) <= 0 ||
    (operation.logical_action_id !== undefined &&
      (typeof operation.logical_action_id !== "string" ||
        !ID.test(operation.logical_action_id))) ||
    (operation.sent_at !== undefined &&
      (typeof operation.sent_at !== "number" ||
        !Number.isFinite(operation.sent_at) ||
        operation.sent_at <= 0)) ||
    typeof operation.protocol_id !== "string" ||
    !isProtocolId(operation.protocol_id) ||
    typeof operation.kind !== "string" ||
    operation.kind !== (operation.payload as { type?: unknown } | null)?.type ||
    (operation.actor_id !== undefined &&
      typeof operation.actor_id !== "string") ||
    new TextEncoder().encode(JSON.stringify(value)).byteLength >
      MAX_MESSAGE_BYTES
  ) {
    throw new Error("invalid_message");
  }
  return value as BrowserRunnerOperation;
}

function parseStateRequest(value: unknown): BrowserRunnerStateRequest | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const request = value as Record<string, unknown>;
  return request.type === "REQUEST_STATE" &&
    typeof request.protocol_id === "string" &&
    isProtocolId(request.protocol_id) &&
    Object.keys(request).length === 2 &&
    new TextEncoder().encode(JSON.stringify(value)).byteLength <= MAX_MESSAGE_BYTES
    ? (value as BrowserRunnerStateRequest)
    : null;
}

function validateProtocolAdapter(adapter: RunnerProtocolAdapter): void {
  if (
    !adapter ||
    !isProtocolId(adapter.protocol_id) ||
    typeof adapter.validate !== "function" ||
    typeof adapter.apply !== "function" ||
    (adapter.projectState !== undefined &&
      typeof adapter.projectState !== "function") ||
    (adapter.projectSnapshotFor !== undefined &&
      typeof adapter.projectSnapshotFor !== "function") ||
    (adapter.actorAttached !== undefined &&
      typeof adapter.actorAttached !== "function") ||
    (adapter.actorDetached !== undefined &&
      typeof adapter.actorDetached !== "function")
  ) {
    throw new TypeError("invalid Runner Protocol Adapter");
  }
}

function isProtocolId(value: string): boolean {
  return /^[a-z][a-z0-9.-]{1,80}@[1-9][0-9]*$/u.test(value);
}

function validateBrowserEvent(value: unknown): asserts value is BrowserEvent {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("invalid_message");
  }
  const event = value as Record<string, unknown>;
  if (event.type === "keyboard") {
    const modifiers = event.modifiers as Record<string, unknown> | null;
    if (
      !["key_down", "key_up"].includes(String(event.kind)) ||
      typeof event.code !== "string" ||
      event.code.length === 0 ||
      event.code.length > 64 ||
      !modifiers ||
      typeof modifiers !== "object" ||
      Array.isArray(modifiers) ||
      !hasExactBooleanKeys(modifiers, ["alt", "control", "meta", "shift"])
    ) {
      throw new Error("invalid_message");
    }
    return;
  }
  if (event.type === "click") {
    validateNormalized(event.x_normalized);
    validateNormalized(event.y_normalized);
    if (!Number.isSafeInteger(event.button)) throw new Error("invalid_message");
    return;
  }
  if (event.type === "scroll") {
    if (!Number.isFinite(event.x) || !Number.isFinite(event.y)) {
      throw new Error("invalid_message");
    }
    return;
  }
  if (event.type === "pointer") {
    if (
      ![
        "pointer_down",
        "pointer_up",
        "pointer_cancel",
        "pointer_move",
      ].includes(String(event.kind)) ||
      !Number.isSafeInteger(event.pointer_id) ||
      !["mouse", "pen"].includes(String(event.pointer_type)) ||
      !Number.isSafeInteger(event.button) ||
      !Number.isSafeInteger(event.buttons)
    ) {
      throw new Error("invalid_message");
    }
    validateNormalized(event.x_normalized);
    validateNormalized(event.y_normalized);
    return;
  }
  throw new Error("invalid_message");
}

function hasExactBooleanKeys(
  value: Record<string, unknown>,
  keys: string[],
): boolean {
  return (
    Object.keys(value).length === keys.length &&
    keys.every((key) => typeof value[key] === "boolean")
  );
}

function createRunnerNonce(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary)
    .replace(/\+/gu, "-")
    .replace(/\//gu, "_")
    .replace(/=+$/gu, "");
}

function validateNormalized(value: unknown): void {
  if (
    typeof value !== "number" ||
    !Number.isFinite(value) ||
    value < 0 ||
    value > 1
  ) {
    throw new Error("invalid_message");
  }
}

function operationFingerprint(
  operation: BrowserRunnerOperation,
  actorId: string,
): string {
  return JSON.stringify({
    actor_id: actorId,
    client_seq: operation.client_seq,
    kind: operation.kind,
    payload: operation.payload,
    protocol_id: operation.protocol_id,
  });
}

function operationIdFrom(value: unknown): string | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value))
    return undefined;
  const operationId = (value as Record<string, unknown>).operation_id;
  return typeof operationId === "string" && ID.test(operationId)
    ? operationId
    : undefined;
}

function epochNow(): number {
  return performance.timeOrigin + performance.now();
}

function normalizeOrigin(value: string): string | null {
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

function rejectCode(
  error: unknown,
  fallback: BrowserRunnerRejectCode,
): BrowserRunnerRejectCode {
  const value = error instanceof Error ? error.message : "";
  return [
    "identity_mismatch",
    "origin_mismatch",
    "capability_rejected",
  ].includes(value)
    ? (value as BrowserRunnerRejectCode)
    : fallback;
}

function snapshotOperationDescriptors(value: readonly RunnerOperationDescriptor[]): RunnerOperationDescriptor[] {
  if (!Array.isArray(value) || value.length > 64) throw new TypeError("invalid operation catalog");
  const names = new Set<string>();
  for (const descriptor of value) {
    if (!descriptor || !/^[a-z][a-z0-9_]{0,79}$/.test(descriptor.kind) || names.has(descriptor.kind) ||
        typeof descriptor.description !== "string" || descriptor.description.length > 512 ||
        !descriptor.input_schema || typeof descriptor.input_schema !== "object" || Array.isArray(descriptor.input_schema)) {
      throw new TypeError("invalid operation descriptor");
    }
    names.add(descriptor.kind);
  }
  const json = JSON.stringify(value.map(({ kind, description, input_schema }) => ({ kind, description, input_schema })));
  if (new TextEncoder().encode(json).byteLength > 32 * 1024) throw new TypeError("operation catalog too large");
  return JSON.parse(json) as RunnerOperationDescriptor[];
}
