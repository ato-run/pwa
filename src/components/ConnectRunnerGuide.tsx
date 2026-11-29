import { t, useLocale } from "@/i18n/locale";
import { Message } from "@/i18n/Message";
import { useState } from "react";
import { accountApiBase } from "../app/connection";
import {
  RunnersAuthError,
  type AttachEnrollment,
  type RunnersApiClient,
} from "../api/runnersClient";
import {
  isDesktop,
  runnerRegister,
  runnerStart,
  runnerStop,
} from "../desktop/bridge";

// The current technical reference for a user-owned Runner is
// ato/docs/guides/connected-runner-self-host.md: build the Connected
// Realization Worker, diagnose the host, then enroll with a short-lived code
// minted here. The retired `ato runner login` / `ato runner serve` commands are
// not part of that flow.
const WORKER = "ato-connected-realization-worker";
const WORK_ROOT = "$HOME/.local/share/ato-runner";
const CREDENTIALS_FILE = "$HOME/.local/share/ato-runner/runner-credentials.json";

const INSTALL_CMD = `cargo install --locked --git https://github.com/ato-run/ato.git ${WORKER}`;
const DOCTOR_CMD = `${WORKER} doctor --work-root "${WORK_ROOT}"`;
// The code is read without terminal echo or shell history; the Worker removes
// it from the environment after the first successful enrollment.
const READ_CODE_CMD =
  "read -rs ATO_RUNNER_ENROLLMENT_TOKEN && export ATO_RUNNER_ENROLLMENT_TOKEN";

function enrollCmd(): string {
  // Use the API origin of the PWA the user is looking at (including staging).
  return `${WORKER} --api-base '${accountApiBase()}' --work-root "${WORK_ROOT}" --runner-credentials-file "${CREDENTIALS_FILE}" --surface-target 127.0.0.1:18421`;
}

function formatExpiry(iso: string): string {
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return iso;
  return at.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

function CopyButton({ text }: { text: string }) {
  useLocale();
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      className="settings-btn"
      onClick={() => {
        void navigator.clipboard
          ?.writeText(text)
          .then(() => {
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
          })
          .catch(() => {});
      }}
      aria-label={t("Copy: {{value0}}", { value0: text })}
    >
      {copied ? t("Copied") : t("Copy")}
    </button>
  );
}

function CommandLine({ cmd }: { cmd: string }) {
  return (
    <div className="guide-cmdline">
      <code className="mono guide-cmd">{cmd}</code>
      <CopyButton text={cmd} />
    </div>
  );
}

interface ConnectRunnerGuideProps {
  /** "primary" is the prominent zero-runners empty state; "secondary" is the
   *  collapsible "connect another" panel shown when runners already exist. */
  variant?: "primary" | "secondary";
  /** The account's Runner API client; the guide mints and revokes its codes. */
  client: RunnersApiClient;
}

/**
 * Connect-a-runner guide.
 *
 * In a normal browser the enrollment code is issued here (single use, ten
 * minutes) and spent by the Connected Realization Worker on a machine the user
 * owns. The token is shown once so it can be copied; it is never logged,
 * persisted or put in the URL. When embedded in Ato Desktop, this device can
 * instead be registered and started through desktop-validated `ato://runner/*`
 * intents.
 *
 * The PWA never accepts a pasted endpoint or token: the code is minted here
 * and only the owning device spends it.
 */
export default function ConnectRunnerGuide({
  variant = "primary",
  client,
}: ConnectRunnerGuideProps) {
  useLocale();
  const [code, setCode] = useState<AttachEnrollment | null>(null);
  const [busy, setBusy] = useState<"create" | "revoke" | null>(null);
  const [error, setError] = useState("");
  const [revoked, setRevoked] = useState(false);

  // Embedded in Ato Desktop: this Mac/PC can itself become a personal Connected
  // Runner. Drive it via native `ato://runner/*` intents instead of asking the
  // user to copy-paste CLI commands.
  if (isDesktop()) {
    return (
      <div className="settings-group connect-guide">
        <div className="settings-group-label">
          {variant === "primary" ? t("Use this device as a runner") : t("This device")}
        </div>
        <p className="settings-action-desc"><Message message={"Register this device as a personal Connected Runner under your account. It runs only your own jobs, and is online while Ato Desktop is open."} /></p>
        <div className="section-actions">
          <button
            type="button"
            className="btn btn--primary"
            onClick={() => runnerRegister()}
          ><Message message={"Register this device"} /></button>
          <button type="button" className="settings-btn" onClick={() => runnerStart()}><Message message={"Start runner"} /></button>
          <button type="button" className="settings-btn" onClick={() => runnerStop()}><Message message={"Stop runner"} /></button>
        </div>
        <p className="settings-action-desc"><Message message={"Registering opens a one-time device-code sign-in in your browser; this device keeps only its own runner token, never your session. Stopping it (or quitting Ato Desktop) takes it offline."} /></p>
      </div>
    );
  }

  async function createCode() {
    setBusy("create");
    setError("");
    setRevoked(false);
    try {
      setCode(await client.createAttachEnrollment());
    } catch (err) {
      setError(
        err instanceof RunnersAuthError
          ? t("Sign in to your Ato account to create an enrollment code.")
          : t("Could not create an enrollment code."),
      );
    } finally {
      setBusy(null);
    }
  }

  async function revokeCode() {
    if (!code) return;
    setBusy("revoke");
    setError("");
    try {
      await client.revokeAttachEnrollment(code.enrollment_id);
      setCode(null);
      setRevoked(true);
    } catch {
      setError(t("Could not revoke the enrollment code."));
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="settings-group connect-guide">
      <div className="settings-group-label">
        {variant === "primary" ? t("Connect your first runner") : t("Connect another runner")}
      </div>
      <p className="settings-action-desc"><Message message={"Run a computer or VM you own as a Connected Runner under this account. It appears here after it enrolls and reports a heartbeat."} /></p>

      <div className="guide-step">
        <div className="settings-action-title"><Message message={"1. Create a one-time enrollment code"} /></div>
        <p className="settings-action-desc"><Message message={"The code enrolls one Runner, expires after 10 minutes, and can be revoked until it is spent."} /></p>
        {code ? (
          <>
            <div className="guide-cmdline">
              <input
                id="runner-enrollment-token"
                className="mono guide-cmd guide-cmd-input"
                readOnly
                autoComplete="off"
                spellCheck={false}
                aria-label={t("Enrollment code")}
                value={code.enrollment_token}
                onFocus={(event) => event.currentTarget.select()}
              />
              <CopyButton text={code.enrollment_token} />
            </div>
            <p className="settings-action-desc">
              {t("Expires at {{value0}}", { value0: formatExpiry(code.expires_at) })}.{" "}
              <Message message={"It is shown only once. Copy it directly to the machine you own; do not add it to logs, tickets or shell history."} />
            </p>
            <div className="section-actions">
              <button
                type="button"
                className="settings-btn settings-btn--danger"
                onClick={() => void revokeCode()}
                disabled={busy === "revoke"}
              >
                {busy === "revoke" ? t("Revoking…") : t("Revoke code")}
              </button>
            </div>
          </>
        ) : (
          <div className="section-actions">
            <button
              type="button"
              className="btn btn--primary"
              onClick={() => void createCode()}
              disabled={busy === "create"}
            >
              {busy === "create" ? t("Creating…") : t("Create enrollment code")}
            </button>
          </div>
        )}
        {revoked && <p className="settings-action-desc"><Message message={"Code revoked. It cannot enroll a Runner any more; create a new code."} /></p>}
        {error && <p className="settings-error" role="alert">{error}</p>}
      </div>

      {import.meta.env.VITE_ATO_DISTRIBUTION === "selfhost" ? (
        <div className="guide-step">
          <div className="settings-action-title"><Message message={"2. Enroll from the ato checkout on the Runner"} /></div>
          <CommandLine cmd="./deploy/selfhost/enroll-runner.sh" />
        </div>
      ) : <>
      <div className="guide-step">
        <div className="settings-action-title"><Message message={"2. Install the Connected Realization Worker"} /></div>
        <CommandLine cmd={INSTALL_CMD} />
        <p className="settings-action-desc"><Message message={"Linux and macOS with Rust installed. This build has no Windows installer."} /></p>
      </div>

      <div className="guide-step">
        <div className="settings-action-title"><Message message={"3. Diagnose the host"} /></div>
        <CommandLine cmd={DOCTOR_CMD} />
        <p className="settings-action-desc"><Message message={"Doctor runs without an account credential or enrollment code. It measures cgroup memory, disk, NVIDIA, Docker and isolation availability; a missing value is unknown, not a pass."} /></p>
      </div>

      <div className="guide-step">
        <div className="settings-action-title"><Message message={"4. Enroll and start"} /></div>
        <p className="settings-action-desc"><Message message={"Read the code without shell echo or history:"} /></p>
        <CommandLine cmd={READ_CODE_CMD} />
        <CommandLine cmd={enrollCmd()} />
        <p className="settings-action-desc"><Message message={"The first enrollment writes device credentials (mode 0600), removes the one-time token and restarts. Later starts reuse the saved identity; do not copy the credential file to another host."} /></p>
      </div>

      </>}

      <div className="guide-step">
        <div className="settings-action-title"><Message message={"Personal connection checklist"} /></div>
        <ul className="guide-checklist">
          <li><Message message={"Code created in this account (one Runner, 10 minutes)"} /></li>
          <li><Message message={"Worker installed on the machine you own; doctor reports its measured capabilities"} /></li>
          <li><Message message={"Credentials kept at mode 0600 on one host only"} /></li>
          <li><Message message={"This device appears online in the list here"} /></li>
          <li><Message message={"Revoke the device here to disconnect it; a new code enrolls a new device"} /></li>
        </ul>
        <p className="settings-action-desc"><Message message={"Registration identifies the device holding this account's credential. It does not certify GPU, isolation or durable storage."} /></p>
      </div>
    </div>
  );
}
