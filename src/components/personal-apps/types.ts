/**
 * Personal Apps v0 — the user-facing vocabulary is "App", everywhere.
 *
 * The server's Compute / ComputeSchema / ComputeInstance split is real and
 * load-bearing, but it is not a distinction anybody adding a to-do list is
 * asked to hold. One App on screen is one ComputeInstance.
 */

export type ComputeOriginKind = "github_public" | "local_upload" | "fork";

export type ExecutionProvider = "personal_runner" | "managed_cloud";

/** Where the owner confirmed this App's process runs. Every start uses it. */
export interface ExecutionPlacement {
  provider: ExecutionProvider;
  approved_at: string;
}

/** A read-only quote for starting an App on one boundary. */
export interface ExecutionOffer {
  provider: { kind: ExecutionProvider | "browser" };
  availability: "ready" | "queue" | "unavailable";
  /** The selector's reason when `availability` is `unavailable`. */
  unavailable_reason?: string | null;
  requires_confirmation: boolean;
  quote_id: string;
  expires_at: string;
}

/** The team Space (an organization) an Instance is shared through. */
export interface InstanceSpace {
  organization_id: string;
  name: string;
  slug: string;
}

export interface PersonalApp {
  prepared_import?: PreparedImport | null;
  surface_kind?: "pixel_stream" | "terminal";
  formation_origin_kind?: "github_public" | null;
  execution_class?:
    | import("@/components/compute/appAccess").AppExecutionClass
    | null;
  runtime_state?: "ready" | "sleeping" | "starting" | "degraded";
  execution_provider?: "managed_cloud" | "personal_runner" | null;
  /** Null until the owner confirms where a Hosted App runs. */
  execution_placement?: ExecutionPlacement | null;
  instance_id: string;
  compute_id: string;
  schema_id: string;
  /** The owner's own name for the App, or the Compute's if they have none. */
  display_name: string;
  /** The App's own name — what clearing a rename gives back. */
  default_display_name: string;
  /** A palette key the owner picked; null means derived from `compute_id`. */
  icon_color: string | null;
  /** A glyph the owner picked; null means the initials of the name. */
  icon_glyph: string | null;
  /** An uploaded picture, as an API PATH carrying the bytes' digest. Null
   *  means the drawn icon. */
  icon_image_path: string | null;
  /** The catalogue listing's own icon, as an absolute URL on the public asset
   *  host — the same one Discover's cards already load, so nothing new is
   *  fetched from an unverified origin and no markup is ever inlined. Null
   *  for an App that did not come from the catalogue. */
  listing_icon_url: string | null;
  /** What this viewer may do. `editor` means somebody shared it with them and
   *  they are using that person's App — so the screen offers them no way to
   *  delete it, replace its software, or share it on. */
  role: "owner" | "editor" | "viewer";
  /** The Space this Instance belongs to, when it is shared with an
   *  organization. Optional: an older API does not send the field, which means
   *  the same as `null` — the Instance is not part of a Space. */
  space?: InstanceSpace | null;
  origin_kind: ComputeOriginKind;
  origin_key: string | null;
  /** The Discover listing this App was Added from, when there is one. Lets a
   *  non-source-owner read the PUBLIC source route for an added App. Optional:
   *  an older API does not send it. */
  discover_app_id?: string | null;
  host_slug: string;
  /** The stable URL a person keeps. It survives every change but deletion. */
  app_url: string;
  status: string;
  created_at: string;
  updated_at: string;
  /** A verified portable import exists and can be exported without Formation. */
  portable_export_available?: boolean;
  /** Present only for a bounded Discover Try. Lifecycle metadata, not K/D. */
  public_try_expires_at?: string | null;
  /** Snapshot from the admitted attempt: null explicitly means no trial limit. */
  public_try_limit_seconds?: number | null;
  public_guest_try?: { bundle_id: string; derivation_ref: string };
  /** Mutable Instance availability policy; never part of the Capsule. */
  runtime_policy?: RuntimePolicy;
  /** Operator-granted network authority and stable TCP addresses. */
  network_controls?: InstanceNetworkControls;
  /** A Run is intentionally withheld until mutable Instance setup exists. */
  setup_required?: { code: "tcp_egress_grant_required" } | null;
}

export interface PreparedImport {
  /** Selected Native D presentation; no credentials or placement identity. */
  realization?: "native_oci_container";
  session_surface?: unknown;
  bundle_id: string;
  bundle_sha256: string;
  root_contract_ref: string;
  derivation_ref: string;
  placement: import("@/api/portableApplicationClient").PortablePlacement;
  idempotency_key: string;
  run_id: string | null;
  lease_id: string | null;
  lease_status: string | null;
  lease_expires_at: string | null;
  stop_requested_at: string | null;
  verification_status: "pending" | "verified" | "failed";
  verification_receipt:
    | import("@/api/portableApplicationClient").ContractVerificationReceipt
    | null;
}

export interface RuntimePolicy {
  mode: "on_demand" | "always_on";
  desired_state: "running" | "stopped";
  generation: number;
  reconcile_status:
    | "idle"
    | "waiting"
    | "launching"
    | "starting"
    | "running"
    | "degraded";
  failure_count: number;
  next_restart_at: string | null;
  last_failure_code: string | null;
}

export interface InstanceNetworkControls {
  egress_grants: Array<{
    binding_id: string;
    service_id: string;
    destination_cidr: string;
    ports: number[];
    generation: number;
    status: string;
  }>;
  fixed_tcp_allocations: Array<{
    port_id: string;
    runner_id: string;
    address: string;
    generation: number;
    status: string;
  }>;
}

/**
 * What Discover says about one of my Apps.
 *
 * Not a property of this Instance: publishing is a decision about the App
 * itself, so the same answer comes back from any of my Instances of it — and
 * null for anybody who is not its publisher.
 */
export interface DiscoverPublication {
  id: string;
  version?: number;
  schema_id?: string;
  status: "published" | "hidden";
  title: string;
  description: string;
  /** The publication's source access policy. A publication property, never a
   *  Compute field. Missing on an older API: treat as `open`. */
  source_visibility: "open" | "private";
  published_at: string | null;
  updated_at: string;
}

/**
 * How an App's source should be shown or handed out.
 *
 * Discriminated on `kind` because the PUBLIC answer for a private source is
 * intentionally `{ visibility: "private" }` alone — no `kind`, no URL. A
 * consumer MUST handle that masked case before looking at `kind`.
 *
 * `github` is a link out to the repository (the Ato-side archive is not the
 * intended destination for a GitHub App). `download` is the verified source
 * tree as a single file or a ZIP, keyed on `schema_id + source_digest` so the
 * URL can never later serve a different revision.
 */
export interface MaskedPrivateSourcePresentation {
  visibility: "private";
  kind?: never;
}
export interface GithubSourcePresentation {
  visibility: "open" | "private";
  kind: "github";
  repository_url?: string;
  revision_url?: string;
}
export interface DownloadSourcePresentation {
  visibility: "open" | "private";
  kind: "download";
  format?: "file" | "zip";
  filename?: string;
  file_count?: number;
  source_digest?: string;
  download_url?: string;
  files_url?: string;
  file_url?: string;
}
export type AppSourcePresentation =
  | MaskedPrivateSourcePresentation
  | GithubSourcePresentation
  | DownloadSourcePresentation;

/**
 * Where the Add App flow currently is. These are the words shown to the
 * person, in order; nothing here leaks the authoring pipeline's own stages.
 */
export type AddAppPhase =
  | "idle"
  | "uploading"
  | "reading_source"
  | "detecting"
  | "building"
  | "finishing"
  | "done"
  | "failed";

export interface AddAppState {
  phase: AddAppPhase;
  /** One short line, written for somebody who did not read this code. */
  message: string;
  submissionId: string | null;
  app: PersonalApp | null;
  error: string | null;
}

/**
 * What a person made with an App, described as data rather than as storage.
 *
 * `storage.kind` is metadata: the UI reports which backend holds this and
 * never organises itself around it, so a filesystem-backed App renders through
 * the same components as a browser-backed one.
 */
export type DataStorageKind =
  | "browser_local_storage"
  /** `window.storage` — the Claude Artifact compatibility lane. */
  | "instance_shared_storage"
  | "process_filesystem"
  | "none";

export type DataShape =
  | "text"
  | "number"
  | "boolean"
  | "list"
  | "record"
  | "empty";

export interface DataItem {
  id: string;
  /**
   * Which internal lane this came out of. Two lanes may hold the same key, so
   * a list keys on `lane` + `id` and never on `id` alone.
   */
  lane: DataStorageKind;
  /** The App's own key, read back as words. */
  label: string;
  shape: DataShape;
  /** One line, readable without expanding anything. */
  summary: string;
  detail: string;
  detail_truncated: boolean;
  bytes: number;
}

/** One internal persistence lane, with its own independent revision line. */
export interface DataLane {
  kind: DataStorageKind;
  protocol: string;
  revision: number;
  updated_at: string | null;
  item_count: number;
  total_bytes: number;
  /** Why THIS lane shows nothing. Not the same as it holding nothing. */
  unavailable_reason?: string;
}

export interface DataPreview {
  /** LEGACY: the BrowserState lane alone. Read `lanes` for the real answer. */
  storage: { kind: DataStorageKind; protocol: string };
  /**
   * LEGACY: the BrowserState revision, and only that. Lanes have independent
   * fences, so there is deliberately no aggregate revision to read.
   */
  revision: number;
  /** Across every lane. */
  updated_at: string | null;
  item_count: number;
  total_bytes: number;
  items: DataItem[];
  items_truncated: boolean;
  /** Why there is nothing to show, when that is not the same as "nothing". */
  unavailable_reason?: string;
  /** Every internal persistence lane, reported separately. */
  lanes: DataLane[];
}

/**
 * One App, and every separate set of data a person keeps in it.
 *
 * The server models this as one Compute with several ComputeInstances. On
 * screen it must not look like several Apps: five instances of 2048 are one
 * game with five saves, and showing five identical tiles asks a question about
 * our database instead of answering one about their apps.
 */
export interface AppGroup {
  compute_id: string;
  display_name: string;
  /** Personalization is per (person, Compute), so it is a fact about the
   *  GROUP — every data set of one App wears the same icon. */
  icon_color: string | null;
  icon_glyph: string | null;
  icon_image_path: string | null;
  listing_icon_url: string | null;
  /** Most recently updated first — a launcher resumes, it does not shuffle. */
  instances: PersonalApp[];
}

/**
 * Somebody in an App right now.
 *
 * The presence plane's pseudonym, never account identity: an animal, a colour
 * and a role. That is deliberate — a `shared_instance` guest can be signed out
 * entirely, and they still get to be somebody on screen.
 */
export interface PresenceParticipant {
  participant_session_id: string;
  display: string;
  animalEmoji: string;
  color: string;
  role: "owner" | "editor" | "viewer";
}

export interface InstancePresence {
  instance_id: string;
  compute_id: string;
  online: number;
  participants: PresenceParticipant[];
}

export type OperatorActor =
  | {
      kind: "human";
      actorId: string;
      principalId: string;
      displayName?: string;
      avatarUrl?: string;
    }
  | {
      kind: "agent";
      actorId: string;
      source: "mcp";
      clientKind: "chatgpt" | "claude" | "opencode" | "unknown";
      displayName: string;
      ownerPrincipalId?: string;
    };

export interface OperatorActivity {
  actor: OperatorActor;
  last_applied_at: number;
  run_seq?: number;
}

export interface InstanceOperators {
  instance_id: string;
  compute_id: string;
  operators: OperatorActivity[];
}

/** A checkpoint, restore or delete of an App's Runner-local volume. */
export interface VolumeOperationView {
  id: string;
  kind: "checkpoint" | "restore" | "delete";
  status:
    | "waiting_for_stop"
    | "running"
    | "succeeded"
    | "failed"
    | "interrupted";
  error: string | null;
  created_at?: string;
  finished_at: string | null;
  recovery_hold?: {
    generation: number;
    status: "active" | "released";
  } | null;
}

/**
 * An App whose saved data lives in a volume on its Runner (owner only).
 * `null` for any other App.
 */
export interface VolumeSummary {
  status: "provisioning" | "ready" | "missing" | "none";
  capacity_bytes: number | null;
  usage_bytes: number | null;
  usage_measured_at: string | null;
  latest_checkpoint_id: string | null;
  /** A checkpoint exists and nothing has written since: exportable as is. */
  checkpoint_current: boolean;
  checkpoints: { revision_id: string; created_at: string; byte_size: number }[];
  active_operation: Pick<VolumeOperationView, "id" | "kind" | "status"> | null;
  recent_operations: VolumeOperationView[];
}
