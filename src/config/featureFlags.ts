export function isBetaWaitlistEnabled(): boolean {
  return import.meta.env.VITE_BETA_WAITLIST_ENABLED === "true";
}

/** Signed-out Try/Join entrypoint. Unset/false/0 always fails closed. */
export function isPublicParticipationEnabled(): boolean {
  const value = import.meta.env.VITE_PUBLIC_PARTICIPATION_ENABLED as
    string | undefined;
  return value === "1" || value === "true";
}

/** Portable Transfer is rollout-gated independently in the API and PWA. */
export function isTransfersEnabled(): boolean {
  return import.meta.env.VITE_TRANSFERS_ENABLED === "true";
}

/** Opt-in discovery workspace; legacy Home remains the default. */
export function isDiscoveryWorkspaceEnabled(): boolean {
  const value = import.meta.env.VITE_DISCOVERY_WORKSPACE_ENABLED;
  return value === "true" || value === "1";
}

/**
 * Library rail in the Discover workspace (Explore apps / Your space /
 * Favorites / Import app). Off by default: the header's Discover/Library tabs
 * already cover navigation, and the rail's favorites shortcuts can wait until
 * they earn their place. Unset/false/0 always fails closed.
 */
export function isDiscoveryLibraryRailEnabled(): boolean {
  const value = import.meta.env.VITE_DISCOVERY_LIBRARY_RAIL_ENABLED;
  return value === "true" || value === "1";
}

/**
 * Runner data policy (data/log opt-in, retention, storage destination and
 * deletion requests — ato-api ISSUE-08). Off unless explicitly enabled: the
 * server route is a hidden 404 while its own flag is off, so the UI must not
 * offer controls that could not be saved. Unset/false/0 fails closed.
 */
export function isRunnerDataOptInEnabled(): boolean {
  return import.meta.env.VITE_RUNNER_DATA_OPTIN === "true";
}

/**
 * Home widgets (pinned surfaces + Add to Home). Off unless explicitly
 * enabled: unset/false/0 always fails closed.
 */
export function isWidgetsEnabled(): boolean {
  return import.meta.env.VITE_WIDGETS_ENABLED === "true";
}

/**
 * Owner Runner usage controls (drain / undrain / stop usage + Surface label).
 * Off unless explicitly enabled: the API endpoints behind them are themselves
 * gated by RUNNER_OWNER_CONTROLS_ENABLED and answer 404 when that is off, so
 * unset/false always fails closed and renders no controls.
 */
export function isOwnerRunnerControlsEnabled(): boolean {
  return import.meta.env.VITE_OWNER_RUNNER_CONTROLS === "true";
}

/**
 * Secret input for a Discover listing whose verified definition declares
 * required Bindings. Off unless explicitly enabled: while it is off the
 * launch screens keep today's behavior (no Binding prompt), so an App that
 * needs a secret simply cannot be started from Discover. Unset/false/0 fails
 * closed.
 */
export function isDiscoverBindingLaunchEnabled(): boolean {
  const value = import.meta.env.VITE_DISCOVER_BINDING_LAUNCH;
  return value === "true" || value === "1";
}
