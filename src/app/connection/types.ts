// The runtime connection contract.
//
// The PWA is one application with one set of clients. Where it is running —
// hosted against api.ato.run, or local against a Coordinator inside Ato Desktop
// — is data, not a code path. Nothing in the app branches on `isLocal`; it
// reads the resolved profile and behaves accordingly.

/**
 * Capability vocabulary: what the connected API can do.
 *
 * A screen that needs an endpoint asks for its capability instead of calling
 * and tolerating a 404, so a connection that lacks it issues no request at
 * all. Each name below maps to concrete routes; a profile lists a capability
 * only when its API serves every one of them. This is presentation: the
 * server still authorizes each request.
 */
export type Capability =
  | "public_feed"
  | "search"
  | "oauth"
  | "managed_compute"
  | "billing"
  | "local_library"
  | "activity"
  | "agent_controller"
  | "participation"
  | "browser_adapter"
  /** `POST /v1/selfhost/surfaces/:id/open`: apps open through a granted app session. */
  | "surface_open_grant"
  /** `GET /v1/compute-instances/operators`: who is operating each app. */
  | "operator_activity"
  /** `DELETE /v1/computes/:id/instances`: remove an app and all its data in one step. */
  | "app_removal"
  /** `/v1/computes/:id/personalization` and `/icon`: rename an app, change its icon. */
  | "app_personalization"
  /** `/v1/compute-instances/:id/shares*`, `/v1/invites/*`: share an owned app. */
  | "sharing"
  /** `/v1/account/profile`: change the display name. */
  | "account_profile_edit"
  /** `PUT`/`DELETE /v1/account/image`: the signed-in account's picture. */
  | "account_image"
  /** `/api/auth/list-sessions`, `revoke-session*`: signed-in devices. */
  | "account_sessions"
  /** `/api/auth/list-accounts`, link/unlink: OAuth sign-in methods. */
  | "account_login_methods"
  /** `/api/auth/passkey/*`: the API serves passkey management for the signed-in account. */
  | "account_passkeys"
  /** `/v1/account/export`, `DELETE /v1/account`: export and delete the account. */
  | "account_data"
  /** `/v1/account/storage`, `/v1/data-resources*`: saved app data and storage use. */
  | "storage_usage"
  /** `/v1/mcp/*`, `/v1/oauth/*`: connected AI and per-app permissions. */
  | "mcp";

/** How requests to `httpEndpoint` are authenticated. */
export type ConnectionAuth =
  | { kind: "cookie" }
  | { kind: "bearer"; token: string };

export type ConnectionProfile = {
  kind: "hosted" | "local" | "selfhost";
  /** Origin (plus optional base path) for the account HTTP API. No trailing slash. */
  httpEndpoint: string;
  /**
   * WebSocket base derived from `httpEndpoint`.
   *
   * Hosted code does not use this today: every realtime URL the PWA opens is
   * handed to it by the server (the authoring terminal URL, an Activity room
   * URL), not built from a base. It is part of the contract because the local
   * realization has no server to hand one over, and because a profile that
   * describes only half a connection invites a second, parallel knob.
   */
  realtimeEndpoint: string;
  auth: ConnectionAuth;
  capabilities: Capability[];
};

/**
 * What the Desktop shell injects at startup, before the app boots.
 *
 * Deliberately narrower than ConnectionProfile: the shell states the facts it
 * owns, and the resolver derives the rest. `httpEndpoint` is nullable because
 * the Coordinator's port is not known until it has actually bound one — the
 * app must be able to render an honest "Coordinator unavailable" state rather
 * than pretend an endpoint exists.
 */
export type InjectedConnection = {
  kind: "local";
  httpEndpoint: string | null;
  auth?: ConnectionAuth;
  capabilities?: Capability[];
};
