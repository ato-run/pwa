/**
 * The host's management APIs, as the PWA calls them.
 *
 * The team and administrator routes are same-origin routes of the installation
 * this page was served by: the browser's own cookie session is the authority,
 * so there is no token to attach. A refusal is the JSON body
 * `{ "error": "<code>" }`; each code has one meaning, and the screens show
 * that meaning instead of the code (a person cannot act on "last_owner").
 */

/** A refusal from a management route, with the code the API chose. */
export class SelfhostApiError extends Error {
  readonly code: string;
  readonly status: number;

  constructor(code: string, status: number) {
    super(code);
    this.name = "SelfhostApiError";
    this.code = code;
    this.status = status;
  }
}

/** The fallback meaning for a refusal this build does not know. */
export const UNKNOWN_REFUSAL = "Couldn’t complete that request. Try again.";

/**
 * What each refusal code means to the person reading it. An English source
 * string: the screens pass it through the translation function like every
 * other label.
 */
const REFUSALS: Record<string, string> = {
  auth_required: "Sign in again to continue.",
  account_suspended: "This account is suspended.",
  origin_rejected:
    "This request came from another site. Reload the page and try again.",
  invalid_request: "That request was not valid.",
  team_not_found: "This team could not be found, or you are not a member of it.",
  manager_required: "Only a team's owners and admins can manage it.",
  owner_required: "Only a team's owner can do that.",
  last_owner: "A team needs at least one owner.",
  account_not_found: "No account on this installation has that email address.",
  member_not_found: "That person is not a member of this team.",
  already_member: "That person is already a member of this team.",
  invalid_role: "Choose member, admin or owner.",
  invalid_name: "Names are at most 200 characters.",
  instance_owner_required: "Only the app's owner can share it with a team.",
  instance_not_found: "That app could not be found.",
  already_shared: "That app is already shared with this team.",
  shared_with_another_organization:
    "That app is shared with another team. Remove it from that team first.",
  not_shared: "That app is not shared with this team.",
  already_linked:
    "That member already has an app account. Clear it before setting a new one.",
  not_linked: "That member has no app account to clear.",
  account_taken: "That app account is already used by another member.",
  invalid_account:
    "An app account is 1–255 printable characters without spaces.",
  user_not_found: "That account could not be found.",
  email_taken: "An account with that email address already exists.",
  invalid_title: "A title is at most 120 characters.",
  invalid_instructions: "Instructions are at most 32 KiB.",
  invalid_ttl: "The setup code lifetime is 1–168 hours.",
  not_admin: "That person is not an administrator.",
  last_admin: "The last administrator cannot be removed.",
  host_owner:
    "The host owner cannot be suspended, deleted or removed as administrator.",
  self: "You cannot suspend your own account.",
  owns_instance:
    "This account still owns an app. Remove the app before deleting the account.",
  owns_compute:
    "This account still owns a compute. Remove it before deleting the account.",
  owns_data_resource:
    "This account still owns a data resource. Remove it before deleting the account.",
  owns_runner:
    "This account still owns a Runner. Remove the Runner before deleting the account.",
  holds_runner_enrollment:
    "This account still holds a Runner enrollment. Revoke it before deleting the account.",
  owns_portable_import:
    "This account still owns a portable import. Remove it before deleting the account.",
  owns_portable_import_request:
    "This account still has a portable import request. Remove it before deleting the account.",
  owns_portable_bundle:
    "This account still owns a portable bundle. Remove it before deleting the account.",
  owns_organization:
    "This account still owns a team. Transfer ownership before deleting the account.",
  member_of_instance:
    "This account is still a member of an app. Remove that membership before deleting the account.",
  member_of_organization:
    "This account is still a member of a team. Remove that membership before deleting the account.",
  admin: "Administrators cannot be deleted. Remove the administrator role first.",
  already_owner: "The owner already has that app.",
  not_member: "That person is not a member of that app.",
  organization_not_found: "That team could not be found.",
  invalid_setup_code: "That setup code is not valid.",
};

/** The meaning of one refusal code, in English for the translation function. */
export function selfhostRefusal(code: string): string {
  return REFUSALS[code] ?? UNKNOWN_REFUSAL;
}

/** The message for anything a management request threw. */
export function selfhostFailure(cause: unknown): string {
  return cause instanceof SelfhostApiError
    ? selfhostRefusal(cause.code)
    : UNKNOWN_REFUSAL;
}

export type RequestOptions = {
  method?: "GET" | "POST" | "PATCH" | "PUT" | "DELETE";
  body?: unknown;
  signal?: AbortSignal;
  /** Injected in tests; the screens use the page's own fetch. */
  fetch?: typeof fetch;
};

/** One same-origin management request, with the API's refusal as an error. */
export async function selfhostRequest<T = void>(
  path: string,
  options: RequestOptions = {},
): Promise<T> {
  const doFetch = options.fetch ?? fetch;
  const hasBody = options.body !== undefined;
  const response = await doFetch(path, {
    method: options.method ?? "GET",
    credentials: "same-origin",
    cache: "no-store",
    signal: options.signal,
    headers: hasBody
      ? { Accept: "application/json", "content-type": "application/json" }
      : { Accept: "application/json" },
    body: hasBody ? JSON.stringify(options.body) : undefined,
  });
  if (!response.ok) {
    const payload: unknown = await response.json().catch(() => null);
    const record =
      payload && typeof payload === "object" && !Array.isArray(payload)
        ? (payload as Record<string, unknown>)
        : {};
    const code = typeof record.error === "string" ? record.error : "invalid_request";
    throw new SelfhostApiError(code, response.status);
  }
  if (response.status === 204) return undefined as T;
  const payload: unknown = await response.json().catch(() => null);
  return payload as T;
}

/** A JSON object, or an empty one — response shapes are read defensively. */
export function recordOf(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

/** An array, or an empty one. */
export function arrayOf(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

/** A trimmed non-empty string, or null. */
export function textOf(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value : null;
}
