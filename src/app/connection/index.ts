export type {
  Capability,
  ConnectionAuth,
  ConnectionProfile,
  InjectedConnection,
} from "./types";
export { applyAuth, withConnectionAuth } from "./auth";
export { fetchWithConnectionAuth } from "./authedFetch";
export {
  accountApiBase,
  connectionProfile,
  hasCapability,
  isConnectionAvailable,
  DEFAULT_ACCOUNT_API_BASE,
} from "./resolveProfile";
