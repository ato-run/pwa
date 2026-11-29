import { useCallback, useEffect, useRef, useState } from "react";
import { Sparkles } from "lucide-react";
import {
  buildAiConnectionPrompt,
  type AiConnectionTarget,
} from "@/app/aiConnection/connectionPrompt";
import { useExtensions } from "@/app/extensions/registry";
import { getLocale, t, useLocale } from "@/i18n/locale";
import { Message } from "@/i18n/Message";
import "./aiPrompt.css";

/** One owned Instance, as an app details surface already holds it. */
export type AiAppPromptInput = {
  appName: string;
  instanceId: string;
  appUrl: string | null;
};

/**
 * What the copy just did. `not-instance` is the public-Listing case: there is
 * no Instance to name yet, so the entry explains that the app must be in the
 * Library first instead of copying a prompt that could not work.
 */
export type AiPromptFeedback =
  | { kind: "idle" }
  | { kind: "copied" }
  | { kind: "unavailable" }
  | { kind: "not-instance" }
  | { kind: "fallback"; prompt: string };

/** How long the short confirmation and the two explanations stay on screen. */
const NOTICE_MS = 6000;

async function copyText(text: string): Promise<boolean> {
  if (typeof navigator === "undefined" || !navigator.clipboard) return false;
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // A denied or unavailable clipboard is not an error to swallow: the
    // caller offers the prompt itself, selected, to copy by hand.
    return false;
  }
}

/**
 * Copy the connection prompt for an Instance (or, with `null`, explain that a
 * public Listing has to be in the Library first) and for the account.
 *
 * The prompt is built at the moment of the copy from the installed extension
 * set and the current UI language, so nothing about the deployment or the
 * person's app is baked into a component. A deployment without `ai` copies
 * nothing and says so.
 */
export function useAiPromptCopy() {
  const ai = useExtensions().ai;
  const [feedback, setFeedback] = useState<AiPromptFeedback>({ kind: "idle" });
  const timer = useRef<number | null>(null);

  const clearTimer = useCallback(() => {
    if (timer.current !== null) {
      window.clearTimeout(timer.current);
      timer.current = null;
    }
  }, []);
  useEffect(() => clearTimer, [clearTimer]);

  const show = useCallback(
    (next: AiPromptFeedback) => {
      clearTimer();
      setFeedback(next);
      if (next.kind !== "fallback" && next.kind !== "idle") {
        timer.current = window.setTimeout(() => {
          timer.current = null;
          setFeedback({ kind: "idle" });
        }, NOTICE_MS);
      }
    },
    [clearTimer],
  );

  const copy = useCallback(
    async (target: AiConnectionTarget) => {
      if (!ai) {
        show({ kind: "unavailable" });
        return;
      }
      const prompt = buildAiConnectionPrompt(ai, target, getLocale());
      show(
        (await copyText(prompt))
          ? { kind: "copied" }
          : { kind: "fallback", prompt },
      );
    },
    [ai, show],
  );

  const copyAppPrompt = useCallback(
    (app: AiAppPromptInput | null) => {
      if (!ai) {
        show({ kind: "unavailable" });
        return;
      }
      if (!app) {
        show({ kind: "not-instance" });
        return;
      }
      void copy({
        kind: "app",
        appName: app.appName,
        instanceId: app.instanceId,
        appUrl: app.appUrl,
      });
    },
    [ai, copy, show],
  );

  const copyAccountPrompt = useCallback(() => {
    void copy({ kind: "account" });
  }, [copy]);

  const dismiss = useCallback(() => show({ kind: "idle" }), [show]);

  return { feedback, copyAppPrompt, copyAccountPrompt, dismiss };
}

/** The "Use with AI" control: a labelled action, or an icon in a compact row. */
export function AiPromptButton({
  className,
  iconOnly = false,
  onClick,
}: {
  className?: string;
  iconOnly?: boolean;
  onClick: () => void;
}) {
  const label = t("Use with AI");
  return (
    <button
      type="button"
      className={className}
      aria-label={iconOnly ? label : undefined}
      title={iconOnly ? label : undefined}
      onClick={onClick}
    >
      <Sparkles size={17} aria-hidden="true" />
      {iconOnly ? null : <Message message={"Use with AI"} />}
    </button>
  );
}

/** The short confirmation, the two explanations, or the manual-copy dialog. */
export function AiPromptFeedback({
  feedback,
  onDismiss,
}: {
  feedback: AiPromptFeedback;
  onDismiss: () => void;
}) {
  useLocale();
  if (feedback.kind === "idle") return null;
  if (feedback.kind === "fallback") {
    return <ManualCopyDialog prompt={feedback.prompt} onClose={onDismiss} />;
  }
  const message =
    feedback.kind === "copied"
      ? t("Copied. Paste it into the AI you use.")
      : feedback.kind === "unavailable"
        ? t(
            "This Ato environment does not support connections from external AI.",
          )
        : t("To use this with AI, first add the app to your Library");
  return (
    <div className="ai-prompt-toast" role="status">
      {message}
    </div>
  );
}

/**
 * The clipboard refused, so show the prompt itself: read-only, selected on
 * open, and closable with Escape or the button.
 *
 * A native modal <dialog> rather than an overlay div: this can be opened from
 * inside the app details dialog (itself modal), and the browser then stacks
 * this one above it in the top layer. Escape therefore closes only this
 * prompt, not the details sheet underneath it.
 */
function ManualCopyDialog({
  prompt,
  onClose,
}: {
  prompt: string;
  onClose: () => void;
}) {
  const element = useRef<HTMLDialogElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const dialog = element.current;
    if (dialog) {
      if (typeof dialog.showModal === "function") {
        if (!dialog.open) dialog.showModal();
      } else {
        dialog.setAttribute("open", "");
      }
    }
    field.current?.focus();
    field.current?.select();
    return () => {
      if (typeof dialog?.close === "function") {
        if (dialog.open) dialog.close();
      } else {
        dialog?.removeAttribute("open");
      }
    };
  }, []);
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      // Handle Escape before the platform's dialog default action, so the
      // details sheet underneath stays open.
      event.preventDefault();
      onClose();
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [onClose]);
  return (
    <dialog
      ref={element}
      className="ai-prompt-dialog"
      role="dialog"
      aria-modal="true"
      aria-labelledby="ai-prompt-dialog-title"
      aria-describedby="ai-prompt-dialog-help"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <h2 id="ai-prompt-dialog-title">{t("Copy the prompt manually")}</h2>
      <p id="ai-prompt-dialog-help">
        {t(
          "Couldn’t copy the prompt. Select the text below and copy it manually.",
        )}
      </p>
      <textarea
        ref={field}
        className="ai-prompt-text"
        readOnly
        value={prompt}
        aria-label={t("AI connection prompt")}
        onFocus={(event) => event.currentTarget.select()}
      />
      <div className="ai-prompt-dialog-actions">
        <button type="button" className="wizard-btn" onClick={onClose}>
          {t("Close")}
        </button>
      </div>
    </dialog>
  );
}
