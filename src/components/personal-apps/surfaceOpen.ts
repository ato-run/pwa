/**
 * Opening an app on a self-hosted installation.
 *
 * The host grants an app session at `POST /v1/selfhost/surfaces/:id/open`.
 * Answered as HTML, that route is an intermediate page with an "Open app"
 * button: the person sees it before the app. Answered as JSON
 * (`Accept: application/json`), it hands back the same ticket that page would
 * submit, and this module completes the exchange directly — a real form POST
 * to `exchange_url`, so the browser navigates at the top level and the app
 * host can set its cookie. That is exactly what the page does, without drawing
 * it first.
 *
 * A ticket is a one-time grant for the app host. It is never put in a URL,
 * storage or a log: it only ever exists as a hidden form field on its way to
 * `exchange_url`.
 */

export interface SurfaceOpenTicket {
  exchange_url: string;
  ticket: string;
}

/** Where the management host issues an app session for one owned instance. */
export function surfaceOpenAction(instanceId: string): string {
  return `/v1/selfhost/surfaces/${encodeURIComponent(instanceId)}/open`;
}

/**
 * The browsing context a surface-open form submits into.
 *
 * A new tab, not `window.open`: the browser treats a form submission as the
 * navigation the person asked for, so no popup blocker refuses it. `noopener`
 * keeps the app from reaching back at the Library tab it was opened from.
 *
 * Both are valid attributes on a <form>, but the installed React 18 typings do
 * not list `rel` there, so callers spread these rather than write them inline.
 */
export const SURFACE_OPEN_FORM_TARGET = {
  target: "_blank",
  rel: "noopener",
} as const;

/** The page's own address, or a stand-in for a caller without a document. */
function documentBase(): string {
  return typeof window !== "undefined" && window.location
    ? window.location.href
    : "https://selfhost.invalid/";
}

/**
 * The ticket the grant route answers with as JSON.
 *
 * The exchange is a browser navigation, so it must be an http(s) address: a
 * payload that named another scheme is not one this page may navigate to.
 * Relative exchanges resolve against this page, which is how a host that
 * serves its app on the same origin answers.
 */
export function parseSurfaceOpenTicket(payload: unknown): SurfaceOpenTicket {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    throw new Error("invalid_surface_open");
  }
  const row = payload as Record<string, unknown>;
  const exchange = row.exchange_url;
  const ticket = row.ticket;
  if (typeof exchange !== "string" || !exchange) {
    throw new Error("invalid_surface_open");
  }
  if (typeof ticket !== "string" || !ticket) {
    throw new Error("invalid_surface_open");
  }
  let url: URL;
  try {
    url = new URL(exchange, documentBase());
  } catch {
    throw new Error("invalid_surface_open");
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    throw new Error("invalid_surface_open");
  }
  return { exchange_url: url.href, ticket };
}

/** Whether this browser can complete the exchange without the host's page. */
export function canOpenWithScript(): boolean {
  return typeof fetch === "function" && typeof document !== "undefined";
}

type RequestOptions = {
  /** Injected in tests; the tile uses the page's own fetch. */
  fetch?: typeof fetch;
};

/** Ask the host for an app session. Rejects on anything but a usable ticket. */
export async function requestSurfaceOpen(
  instanceId: string,
  { fetch: doFetch = fetch }: RequestOptions = {},
): Promise<SurfaceOpenTicket> {
  const response = await doFetch(surfaceOpenAction(instanceId), {
    method: "POST",
    credentials: "same-origin",
    headers: { Accept: "application/json" },
  });
  if (!response.ok) {
    throw new Error(`selfhost_surface_open_http_${response.status}`);
  }
  const payload: unknown = await response.json().catch(() => null);
  return parseSurfaceOpenTicket(payload);
}

export type SubmitSurfaceTicketOptions = {
  /**
   * Browsing context the exchange navigates in, as a frame's `name`; the
   * default is the top-level document, which is where a browser open lands.
   * The workspace does not hand a ticket around: it posts the host's own open
   * page into its tab's iframe, so no ticket ever reaches this page.
   */
  target?: string;
  /** Injected in tests. */
  doc?: Document;
};

/**
 * Submit the ticket the way the host's own page does: a form POST the browser
 * follows as a navigation — top-level by default, or into a named frame.
 *
 * `hidden` rather than an inline style: the page's CSP need not allow inline
 * styles, and the form is never meant to be seen. The ticket only exists as a
 * hidden field of this form; it is never put in a URL, storage or a log.
 */
export function submitSurfaceTicket(
  target: SurfaceOpenTicket,
  options: SubmitSurfaceTicketOptions = {},
): void {
  const doc = options.doc ?? document;
  const form = doc.createElement("form");
  form.method = "post";
  form.action = target.exchange_url;
  form.hidden = true;
  if (options.target) form.target = options.target;
  const field = doc.createElement("input");
  field.type = "hidden";
  field.name = "ticket";
  field.value = target.ticket;
  form.appendChild(field);
  doc.body.appendChild(form);
  form.submit();
}

/**
 * Whether the host will let this workspace frame one App, asked BEFORE the
 * workspace opens the tab's frame.
 *
 * The gateway answers with the administrator's decision for the Instance
 * (`mode`) and what the App's own last document said about being framed
 * (`frameable`): `null` means it has not seen one yet, so the frame is
 * tried exactly as before and the gateway's own messages still decide.
 * Nothing about the App is in the answer — no header, no name, no ticket.
 */
export interface SurfaceEmbed {
  mode: "app" | "allow";
  frameable: boolean | null;
}

/** Where the management host answers the embed question for one Instance. */
export function surfaceEmbedAction(instanceId: string): string {
  return `/v1/selfhost/surfaces/${encodeURIComponent(instanceId)}/embed`;
}

/**
 * Read the embed answer, or `null` when the payload is not one this page can
 * use. `frameable: null` is a usable answer; a missing or malformed field is
 * not, and the caller frames as it did before the host was asked.
 */
export function parseSurfaceEmbed(payload: unknown): SurfaceEmbed | null {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return null;
  }
  const row = payload as Record<string, unknown>;
  if (row.mode !== "app" && row.mode !== "allow") return null;
  const frameable = row.frameable;
  if (frameable !== null && typeof frameable !== "boolean") return null;
  return { mode: row.mode, frameable };
}

/**
 * Ask the host before framing. Any failure — a network error, a refused
 * request, a payload this page cannot read — resolves to `null`, which the
 * caller treats as "frame as before": asking must never block an App that the
 * gateway would have opened.
 */
export async function requestSurfaceEmbed(
  instanceId: string,
  {
    fetch: doFetch = fetch,
    signal,
  }: RequestOptions & { signal?: AbortSignal } = {},
): Promise<SurfaceEmbed | null> {
  try {
    const response = await doFetch(surfaceEmbedAction(instanceId), {
      credentials: "same-origin",
      headers: { Accept: "application/json" },
      ...(signal ? { signal } : {}),
    });
    if (!response.ok) return null;
    const payload: unknown = await response.json().catch(() => null);
    return parseSurfaceEmbed(payload);
  } catch {
    return null;
  }
}
