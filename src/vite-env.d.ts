/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Staging/preview opt-in for hosted AI source exploration. */
  readonly VITE_HOSTED_EXPLORATION_ENABLED?: string;
  readonly VITE_NATIVE_PIXEL_FORMATION_ENABLED?: string;
  /** Opt-in discovery workspace. Unset/false/0 keeps the existing Home. */
  readonly VITE_DISCOVERY_WORKSPACE_ENABLED?: string;
  /** Library rail inside the discovery workspace. Unset/false/0 hides it. */
  readonly VITE_DISCOVERY_LIBRARY_RAIL_ENABLED?: string;
  /** Runner data/log opt-in settings on the Runners list (ato-api ISSUE-08).
   *  Unset/false keeps the controls hidden; the server route is 404 too. */
  readonly VITE_RUNNER_DATA_OPTIN?: string;
  /** Public Run API base (api.ato.run in prod, staging.api.ato.run on staging). */
  readonly VITE_ACCOUNT_API_BASE_URL?: string;
  /** "desktop" for the native client, "selfhost" for the same-origin web UI, unset for hosted. */
  readonly VITE_ATO_DISTRIBUTION?: string;
  /** Enables the internal Managed Cloud demo route. Staging builds only. */
  readonly VITE_MANAGED_CLOUD_DEMO_ENABLED?: string;
  /** Enables "Run on Managed Cloud" in the normal GetRun launch flow. Default off. */
  readonly VITE_MANAGED_CLOUD_RUN_ENABLED?: string;
  /** Enables the Store-card snapshot status UI. Staging builds only (prod inert). */
  readonly VITE_SNAPSHOT_STATUS_ENABLED?: string;
  /** Enables the Store-card "Snapshot Ready" badge (Store Snapshotization v0,
   *  PR 4) — driven ONLY by the server's observed `snapshot_status` field
   *  (capsule_snapshot_metadata, #188/#189), never `snapshot_inventory_eligibility`.
   *  Staging builds only (prod inert) until validated. */
  readonly VITE_SNAPSHOT_READY_BADGE_ENABLED?: string;
  /** Enables the inline LaunchCard UX in the Discover feed (Run-UX plan
   *  PR-A). Default off — the old window.open Run flow stays byte-for-byte
   *  unchanged until this is on. */
  readonly VITE_LAUNCH_CARD_ENABLED?: string;
  /** Enables the console-debug run-funnel analytics sink (Run-UX plan
   *  PR-0A). Default off/no-op in every build, dev included. */
  /** @deprecated migration-only alias for VITE_ANALYTICS_ENABLED; removed in
   *  the analytics cleanup PR. */
  readonly VITE_RUN_FUNNEL_ANALYTICS?: string;
  readonly VITE_ANALYTICS_ENABLED?: string;
  /** Enables the beta-waitlist Home announcement and signup modal.
   * Default off; enabled only in staging after Turnstile is configured. */
  readonly VITE_BETA_WAITLIST_ENABLED?: string;
  /** Public Turnstile site key used by the beta-waitlist modal AND the
   *  Email-OTP send widget (which must render with action `email_otp_send`
   *  to satisfy ato-api's send guard). When empty, email sign-in reports
   *  itself unavailable rather than sending an unverifiable request. */
  readonly VITE_TURNSTILE_SITE_KEY?: string;
  /** Build-time deployment identity. Analytics is disabled when unrecognised —
   *  never inferred from the hostname. */
  readonly VITE_DEPLOY_ENV?: string;
  /** Use production UI gates while retaining the staging deployment origin. */
  readonly VITE_RELEASE_FEATURE_PROFILE?: string;
  readonly VITE_APP_VERSION?: string;
  /** Enables the admin submission wizard route `/submit` (Steps 1–3).
   *  Staging builds only; production stays off. Off ⇒ the route is not
   *  recognized and the wizard issues no requests. */
  readonly VITE_SUBMISSION_WIZARD_ENABLED?: string;
  /** Public Japanese Submission Wizard guide. Defaults by deployment. */
  readonly VITE_SUBMISSION_GUIDE_URL?: string;
  /** Enables signed-out Public Participation UI; the API remains authoritative. */
  readonly VITE_PUBLIC_PARTICIPATION_ENABLED?: string;
  /** Local-dev auth bypass token (multi-device testing over LAN/Tailscale).
   *  Honored ONLY in `vite dev` builds (`import.meta.env.DEV`) together with
   *  ato-api's per-run `DEV_AUTH_BYPASS_TOKEN`. Never set in any committed
   *  env file or deploy script — it is passed per-run from the shell. */
  readonly VITE_DEV_AUTH_BYPASS_TOKEN?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
