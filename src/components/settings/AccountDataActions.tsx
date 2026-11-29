import { t, useLocale } from "@/i18n/locale";
import { Message } from "@/i18n/Message";
import { useEffect, useRef, useState } from "react";
import { Download, Trash2, ArrowLeft } from "lucide-react";
import {
  startAccountVerification,
  sendAccountCode,
  verifyAccountCode,
  downloadAccountExport,
  deleteAccount,
  previewAccountDeletion,
} from "../../api/accountManagementClient";
import { SettingField } from "./SettingsUI";
const blockerCopy: Record<string, string> = {
  subscription: "Cancel your Cloud subscription and wait until it has ended.",
  organization: "Transfer organization ownership before deleting your account.",
  live_state:
    "Some apps use saved-data formats not yet supported by account deletion.",
  activity: "This account has Activities that need to be retired first.",
  cloud: "Cloud resources need to be removed first.",
  runner: "Registered runners need to be retired first.",
  publisher: "Published Store resources need an ownership review first.",
  workspace: "Shared workspaces need to be retired first.",
  capsule: "Some older saved apps are not yet supported by account deletion.",
  object_graph:
    "Some older uploaded files are not yet supported by account deletion.",
  submission:
    "App build and upload files are not yet supported by account deletion.",
};
export default function AccountDataActions({
  email,
  onDeleted,
}: {
  email: string;
  onDeleted: () => void;
}) {
  useLocale();
  const [action, setAction] = useState<"export" | "delete" | null>(null);
  const [stage, setStage] = useState<"details" | "code">("details");
  const [preview, setPreview] = useState<{
    apps: number;
    blockers: string[];
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [challenge, setChallenge] = useState("");
  const [code, setCode] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);
  const inflight = useRef(false);
  useEffect(() => {
    if (action) dialog.current?.showModal?.();
    return () => dialog.current?.close?.();
  }, [action]);
  async function run(fn: () => Promise<void>) {
    if (inflight.current) return;
    inflight.current = true;
    setBusy(true);
    setError("");
    try {
      await fn();
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : t("Couldn’t complete this request. Try again."),
      );
    } finally {
      inflight.current = false;
      setBusy(false);
    }
  }
  function open(kind: "export" | "delete") {
    setAction(kind);
    setStage("details");
    setError("");
    setNotice("");
    setCode("");
    setConfirmation("");
    setPreview(null);
    if (kind === "delete")
      void run(async () => setPreview(await previewAccountDeletion()));
  }
  async function begin() {
    const result = await startAccountVerification(
      action === "delete" ? "delete_account" : "export_account",
    );
    setChallenge(result.challenge_id);
    await sendAccountCode(result.challenge_id);
    setStage("code");
  }
  async function finish() {
    await verifyAccountCode(challenge, code);
    if (action === "export") {
      await downloadAccountExport();
      setNotice("Your account archive has been downloaded.");
      setAction(null);
    } else {
      await deleteAccount(challenge);
      setAction(null);
      onDeleted();
    }
  }
  const blocked =
    action === "delete" && (!preview || preview.blockers.length > 0);
  return (
    <div className="account-data-actions">
      <button
        type="button"
        className="settings-link"
        onClick={() => open("export")}
      >
        <Download size={16} aria-hidden /><Message message={" Export account data"} /></button>
      <button
        type="button"
        className="settings-link account-delete-link"
        onClick={() => open("delete")}
      >
        <Trash2 size={16} aria-hidden /><Message message={" Delete account"} /></button>
      {notice && (
        <p className="settings-success" role="status">
          {notice}
        </p>
      )}
      {action && (
        <dialog
          ref={dialog}
          className="settings-dialog account-data-dialog"
          aria-labelledby="account-data-title"
          onCancel={(e) => {
            e.preventDefault();
            if (!busy) setAction(null);
          }}
        >
          <h2 id="account-data-title">
            {action === "delete"
              ? t("Delete your account")
              : t("Export your account data")}
          </h2>
          {stage === "details" ? (
            <>
              <p>
                {action === "delete"
                  ? t("This permanently removes your profile, owned apps and their saved data. All sign-in sessions and AI connections will stop working. This cannot be undone.")
                  : t("Download a ZIP containing your profile, owned apps, saved browser data, permissions and connection details. Passwords and sign-in tokens are excluded. The current download limit is 32 MB.")}
              </p>
              {action === "delete" && (
                <>
                  {busy && !preview && (
                    <p role="status"><Message message={"Checking your apps and account…"} /></p>
                  )}
                  {preview && (
                    <p><Message message={"{{value0}} will be removed."} values={{ value0: <strong><Message message={"{{value0}} owned {{value1}}"} values={{ value0: preview.apps, value1: preview.apps === 1 ? t("app") : t("apps") }} /></strong> }} /></p>
                  )}
                  {preview?.blockers.length ? (
                    <div role="alert" className="settings-error">
                      <strong><Message message={"Resolve these items before deleting:"} /></strong>
                      <ul>
                        {preview.blockers.map((b) => (
                          <li key={b}>
                            {blockerCopy[b] ||
                              t("Some account resources need to be retired first.")}
                          </li>
                        ))}
                      </ul>
                      <p><Message message={"Your account and data have not been changed. {{value0}}."} values={{ value0: <a
                          href="/legal/contact/"
                          target="_blank"
                          rel="noreferrer"
                        ><Message message={"Contact us for help"} /></a> }} /></p>
                    </div>
                  ) : null}
                  <p><Message message={"Copies of apps already shared with others, anonymous technical records and required billing records may remain. Export your data first if you need a copy."} /></p>
                  {!blocked && (
                    <SettingField
                      label={t("Type DELETE to continue")}
                      htmlFor="account-delete-confirmation"
                    >
                      <input
                        id="account-delete-confirmation"
                        className="settings-input"
                        value={confirmation}
                        disabled={busy}
                        autoComplete="off"
                        onChange={(e) => setConfirmation(e.target.value)}
                      />
                    </SettingField>
                  )}
                </>
              )}
              <p><Message message={"We’ll send a verification code to {{value0}}."} values={{ value0: <strong>{email}</strong> }} /></p>
            </>
          ) : (
            <>
              <p><Message message={"Enter the 6-digit code sent to {{value0}}."} values={{ value0: <strong>{email}</strong> }} /></p>
              <SettingField
                label={t("Verification code")}
                htmlFor="account-data-code"
              >
                <input
                  id="account-data-code"
                  className="settings-input"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  value={code}
                  maxLength={6}
                  disabled={busy}
                  onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
                />
              </SettingField>
              <button
                type="button"
                className="settings-link"
                disabled={busy}
                onClick={() =>
                  void run(async () => {
                    await sendAccountCode(challenge);
                    setCode("");
                  })
                }
              ><Message message={"Resend code"} /></button>
              <button
                type="button"
                className="settings-link account-restart"
                disabled={busy}
                onClick={() => {
                  setStage("details");
                  setCode("");
                  setError("");
                }}
              >
                <ArrowLeft size={14} aria-hidden /><Message message={" Start again"} /></button>
            </>
          )}
          {error && (
            <p className="settings-error" role="alert">
              {t(error)}
            </p>
          )}
          {action === "delete" && !preview && !busy && (
            <button
              type="button"
              className="settings-link"
              onClick={() =>
                void run(async () => setPreview(await previewAccountDeletion()))
              }
            ><Message message={"Retry account check"} /></button>
          )}
          <div className="settings-dialog-actions">
            <button
              type="button"
              className="settings-button"
              autoFocus
              disabled={busy}
              onClick={() => setAction(null)}
            ><Message message={"Cancel"} /></button>
            <button
              type="button"
              className={`settings-button settings-button--${action === "delete" && stage === "code" ? "danger" : "primary"}`}
              disabled={
                busy ||
                (stage === "code"
                  ? code.length !== 6
                  : blocked ||
                    (action === "delete" && confirmation !== "DELETE"))
              }
              onClick={() => void run(stage === "details" ? begin : finish)}
            >
              {busy
                ? t("Working…")
                : stage === "details"
                  ? t("Send verification code")
                  : action === "delete"
                    ? t("Permanently delete account")
                    : t("Verify and download")}
            </button>
          </div>
        </dialog>
      )}
    </div>
  );
}
