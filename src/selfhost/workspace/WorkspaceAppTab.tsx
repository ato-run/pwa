/**
 * One app tab: the app itself inside the workspace.
 *
 * A framed App is the whole tab: its iframe fills the tab's area and no bar is
 * drawn above it. The tab's name is already on the rail or the Dock, and those
 * own the "Open in browser" control too. An App that cannot be framed keeps the
 * browser fallback, which shows its icon and name above the message and the one
 * control that works.
 *
 * Selecting the tab opens the host's own open page inside this tab's iframe: a
 * same-origin form POST to `/v1/selfhost/surfaces/:id/open` whose target is the
 * iframe's name. That page posts its one-time ticket to the App host from the
 * management origin, so the exchange sees the Origin it requires, and the
 * ticket never exists in this page, a URL, storage or a log.
 *
 * A stopped app is not started by selecting its tab. The tab says so and
 * offers the Library's own open action only when the person presses it.
 *
 * Before anything is framed, the tab asks the host whether it may be:
 * `GET /v1/selfhost/surfaces/:id/embed` reports whether the management origin
 * may frame this App. An App that cannot be framed is offered in the browser
 * and remembered (`embed[instanceId] = "browser"`) without opening the frame —
 * the case a Service Worker's cached answer creates, where the gateway never
 * sees the navigation and posts no message at all. A stored fallback is asked
 * again on every visit: an answer that now admits the App (an administrator
 * switched it to `allow`, or its own document changed) clears it and frames.
 *
 * The host can also refuse a frame it did forward: `ato:frame-refused` is
 * remembered for the Instance exactly as before. A lost app session
 * (`ato:app-session-required`) is retried once with a fresh open page; a second
 * refusal falls back for this visit without remembering it.
 *
 * An App whose address is not an https origin is not framed: the tab shows the
 * browser fallback instead, because only that origin's messages are read.
 */
import { useEffect, useRef, useState } from "react";
import { t, useLocale } from "@/i18n/locale";
import { AppIcon } from "@/components/personal-apps/AppIcon";
import { iconImageUrl } from "@/components/personal-apps/computeClient";
import {
  SURFACE_OPEN_FORM_TARGET,
  requestSurfaceEmbed,
  surfaceOpenAction,
  type SurfaceEmbed,
} from "@/components/personal-apps/surfaceOpen";
import type { PersonalApp } from "@/components/personal-apps/types";
import type { WorkspaceEmbedMode } from "./model";
import { workspaceFrameName } from "./ids";

export type AppTabProps = {
  app: PersonalApp;
  embed: WorkspaceEmbedMode;
  /** Whether the Library currently shows the app's process up. */
  running: boolean;
  /** The host refused this Instance's frame; remember the browser fallback. */
  onFrameRefused: (instanceId: string) => void;
  /** The host now admits this Instance's frame; forget a stored fallback. */
  onFrameAllowed: (instanceId: string) => void;
};

/**
 * What the host answered before this tab opened its frame.
 *
 * `pending` is "not asked yet": the tab opens nothing until the answer is in.
 * `frame` carries whether the answer is newer than a stored browser fallback,
 * so a stored fallback is cleared only by an answer that actually admits the
 * App; `browser` is the App this installation cannot frame.
 */
type EmbedVerdict =
  | { kind: "pending" }
  | { kind: "frame"; clearsFallback: boolean }
  | { kind: "browser" };

/** The tab's reading of one `/embed` answer (`null`: unusable or failed). */
function embedVerdict(answer: SurfaceEmbed | null): EmbedVerdict {
  // Nothing readable came back: frame as before, and leave a stored fallback
  // alone — a host that cannot answer is not evidence that the App changed.
  if (answer === null) return { kind: "frame", clearsFallback: false };
  if (answer.mode === "allow" || answer.frameable === true)
    return { kind: "frame", clearsFallback: true };
  if (answer.frameable === false) return { kind: "browser" };
  // Never observed: the gateway's own messages decide, as they did before.
  return { kind: "frame", clearsFallback: false };
}

/** The App's own origin: the only origin its messages may come from. */
function appFrameOrigin(app: PersonalApp): string | null {
  try {
    const url = new URL(app.app_url);
    return url.protocol === "https:" ? url.origin : null;
  } catch {
    return null;
  }
}

/**
 * The Library's own open: a same-origin form POST to the host's open route.
 *
 * With a button (the "Open in browser" controls) it posts into a new tab. The
 * workspace also renders the same form without a button, hidden, and submits it
 * into its tab's iframe (`frame`): the host's page then posts the one-time
 * ticket to the App host from this same origin, so the exchange sees the Origin
 * it requires and the ticket never exists in this page.
 */
export function BrowserOpenForm({
  instanceId,
  className,
  children,
  frame,
  formRef,
  role,
  ariaLabel,
  onSubmit,
}: {
  instanceId: string;
  className?: string;
  children?: React.ReactNode;
  /** A frame's name instead of a new tab: the workspace tab's iframe. */
  frame?: string;
  /** Lets the workspace submit the hidden form once its tab may open. */
  formRef?: React.Ref<HTMLFormElement>;
  /** The submit button's ARIA role, when the form stands in for a menu item. */
  role?: React.AriaRole;
  /** The button's accessible name, for a button whose only content is an icon. */
  ariaLabel?: string;
  /**
   * Runs as the form is submitted. A browser drops the submission when the
   * form has left the document by the time its submit event is over, so a
   * caller that removes the form (the switch sheet folding its row menu) does
   * it a task later, never in this handler.
   */
  onSubmit?: React.FormEventHandler<HTMLFormElement>;
}) {
  if (frame) {
    return (
      <form
        ref={formRef}
        method="post"
        action={surfaceOpenAction(instanceId)}
        target={frame}
        hidden
      />
    );
  }
  return (
    <form
      className="workspace-browser-open"
      method="post"
      action={surfaceOpenAction(instanceId)}
      {...SURFACE_OPEN_FORM_TARGET}
      onSubmit={onSubmit}
    >
      <button
        type="submit"
        className={className}
        role={role}
        aria-label={ariaLabel}
      >
        {children}
      </button>
    </form>
  );
}

export default function WorkspaceAppTab({
  app,
  embed,
  running,
  onFrameRefused,
  onFrameAllowed,
}: AppTabProps) {
  useLocale();
  const instanceId = app.instance_id;
  const frameName = workspaceFrameName(instanceId);
  const frameOrigin = appFrameOrigin(app);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  /** The hidden same-origin open form this tab posts into its iframe. */
  const openForm = useRef<HTMLFormElement | null>(null);
  const retries = useRef(0);
  /** One open page per tab visit; a retry is another submit of that form. */
  const requested = useRef(false);
  const [submitted, setSubmitted] = useState(false);
  const [startRequested, setStartRequested] = useState(false);
  const [sessionFailed, setSessionFailed] = useState(false);
  /** What the host said about framing this App, before this tab opened it. */
  const [verdict, setVerdict] = useState<EmbedVerdict>({ kind: "pending" });

  // A different app is a fresh tab: nothing about the previous one carries.
  useEffect(() => {
    retries.current = 0;
    requested.current = false;
    setSubmitted(false);
    setStartRequested(false);
    setSessionFailed(false);
    setVerdict({ kind: "pending" });
  }, [instanceId]);

  // Ask the host before this tab frames anything: whether the management
  // origin may frame this App at all. The question is asked even for a stored
  // browser fallback, so an App an administrator has switched to `allow` is
  // framed again; it is asked only when the tab would actually open the App,
  // because a stopped app is not started by looking at it.
  useEffect(() => {
    if (frameOrigin === null || requested.current) return;
    if (!running && !startRequested) return;
    const controller = new AbortController();
    let live = true;
    void requestSurfaceEmbed(instanceId, {
      signal: controller.signal,
    }).then((answer) => {
      if (live) setVerdict(embedVerdict(answer));
    });
    return () => {
      live = false;
      controller.abort();
    };
  }, [frameOrigin, instanceId, running, startRequested]);

  // The host's answer is newer than a stored refusal: `allow` (or an App whose
  // own document now admits framing) clears the fallback and the tab frames.
  // The parent persists it, so the next visit starts framed.
  useEffect(() => {
    if (
      verdict.kind === "frame" &&
      verdict.clearsFallback &&
      embed === "browser"
    )
      onFrameAllowed(instanceId);
  }, [embed, instanceId, onFrameAllowed, verdict]);

  // The host answered that this App cannot be framed: remember it, exactly as
  // `ato:frame-refused` does, so the next visit starts in the browser.
  useEffect(() => {
    if (verdict.kind === "browser" && embed !== "browser")
      onFrameRefused(instanceId);
  }, [embed, instanceId, onFrameRefused, verdict]);

  // A stored fallback the host's newer answer admits is not a fallback for
  // this visit either: the tab frames now, and the persisted copy follows.
  const frameAllowed =
    embed === "frame" || (verdict.kind === "frame" && verdict.clearsFallback);
  const mayOpen =
    frameAllowed && verdict.kind === "frame" && !sessionFailed;

  // Open the host's page into this tab's iframe once the tab may open: the app
  // is running, or the person explicitly asked to start it, and the host has
  // answered the embed question. A stopped app is never started here. Nothing
  // leaves the page as a request: this is the same open the Library's "Open in
  // browser" makes, submitted into this iframe.
  useEffect(() => {
    if (!mayOpen || frameOrigin === null) return;
    if (!running && !startRequested) return;
    if (requested.current) return;
    const form = openForm.current;
    if (!form) return;
    requested.current = true;
    form.submit();
    setSubmitted(true);
  }, [frameOrigin, mayOpen, running, startRequested]);

  // The host's messages: accepted only from the App's own origin, from this
  // tab's own iframe window, and for this Instance. Everything else is ignored.
  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      const iframe = iframeRef.current;
      if (!iframe || frameOrigin === null) return;
      if (event.origin !== frameOrigin) return;
      if (event.source !== iframe.contentWindow) return;
      const data: unknown = event.data;
      if (!data || typeof data !== "object" || Array.isArray(data)) return;
      const record = data as Record<string, unknown>;
      if (record.instance_id !== instanceId) return;
      if (record.type === "ato:frame-refused") {
        onFrameRefused(instanceId);
        return;
      }
      if (record.type === "ato:app-session-required") {
        if (retries.current >= 1) {
          // Once is a retry; twice is an app this workspace cannot keep in a
          // frame. The fallback is for this visit, not remembered.
          setSessionFailed(true);
          return;
        }
        retries.current += 1;
        // A fresh open page for this tab: another same-origin form POST into
        // the same iframe, which posts a new ticket for it.
        openForm.current?.submit();
      }
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [frameOrigin, instanceId, onFrameRefused]);

  const browserFallback = (
    <div className="workspace-app-fallback">
      <AppIcon
        name={app.display_name}
        seed={app.compute_id}
        size={56}
        color={app.icon_color}
        glyph={app.icon_glyph}
        imageUrl={iconImageUrl(app.icon_image_path)}
        listingIconUrl={app.listing_icon_url}
      />
      <p className="workspace-app-pane-name">{app.display_name}</p>
      <p>{t("This app can't be opened here.")}</p>
      <BrowserOpenForm instanceId={instanceId} className="workspace-action">
        {t("Open in browser")}
      </BrowserOpenForm>
    </div>
  );

  if (
    !frameAllowed ||
    verdict.kind === "browser" ||
    sessionFailed ||
    frameOrigin === null
  ) {
    return <div className="workspace-app">{browserFallback}</div>;
  }

  const showStart = !running && !startRequested;
  const showStarting = startRequested && !submitted;

  return (
    <div className="workspace-app">
      <div className="workspace-app-body">
        <iframe
          ref={iframeRef}
          name={frameName}
          title={app.display_name}
          className="workspace-app-frame"
        />
        <BrowserOpenForm
          instanceId={instanceId}
          frame={frameName}
          formRef={openForm}
        />
        {showStart ? (
          <div className="workspace-app-pane">
            <AppIcon
              name={app.display_name}
              seed={app.compute_id}
              size={56}
              color={app.icon_color}
              glyph={app.icon_glyph}
              imageUrl={iconImageUrl(app.icon_image_path)}
              listingIconUrl={app.listing_icon_url}
            />
            <p className="workspace-app-pane-name">{app.display_name}</p>
            <button
              type="button"
              className="workspace-action"
              onClick={() => setStartRequested(true)}
            >
              {t("Start and open")}
            </button>
          </div>
        ) : null}
        {showStarting ? (
          <div className="workspace-app-pane">
            <p role="status">{t("Starting app…")}</p>
          </div>
        ) : null}
      </div>
    </div>
  );
}
