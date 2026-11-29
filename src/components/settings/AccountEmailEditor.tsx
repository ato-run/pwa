import { t, useLocale } from "@/i18n/locale";
import { Message } from "@/i18n/Message";
import { useState } from "react";
import {
  startAccountVerification,
  sendAccountCode,
  verifyAccountCode,
  sendNewEmailCode,
  commitNewEmail,
} from "../../api/accountManagementClient";
import { SettingField } from "./SettingsUI";
export default function AccountEmailEditor({
  email,
  onChanged,
}: {
  email: string;
  onChanged: () => void;
}) {
  useLocale();
  const [stage, setStage] = useState<
    "closed" | "address" | "current" | "new" | "done"
  >("closed");
  const [nextEmail, setNextEmail] = useState("");
  const [code, setCode] = useState("");
  const [challenge, setChallenge] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function run(action: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await action();
    } catch (e) {
      setError(e instanceof Error ? e.message : t("Couldn’t update your email."));
    } finally {
      setBusy(false);
    }
  }
  async function begin() {
    const result = await startAccountVerification("change_recovery_email");
    setChallenge(result.challenge_id);
    await sendAccountCode(result.challenge_id);
    setCode("");
    setStage("current");
  }
  async function next() {
    if (stage === "current") {
      await verifyAccountCode(challenge, code);
      await sendNewEmailCode(challenge, nextEmail.trim());
      setCode("");
      setStage("new");
    } else {
      await commitNewEmail(challenge, code);
      setStage("done");
      onChanged();
    }
  }
  return (
    <form
      className="account-email-editor"
      onSubmit={(event) => {
        event.preventDefault();
        if (busy) return;
        if (
          stage === "address" &&
          /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(nextEmail.trim()) &&
          nextEmail.trim().toLowerCase() !== email.toLowerCase()
        )
          void run(begin);
        else if ((stage === "current" || stage === "new") && code.length === 6)
          void run(next);
      }}
    >
      <SettingField
        label={t("Email")}
        description={t("Used to sign in to your account.")}
      >
        <span>{email}</span>
      </SettingField>
      {stage === "closed" && (
        <button
          type="button"
          className="settings-button"
          onClick={() => setStage("address")}
        ><Message message={"Change email"} /></button>
      )}
      {stage === "done" && (
        <p className="settings-success" role="status"><Message message={"Email changed. Use {{value0}} next time you sign in."} values={{ value0: nextEmail }} /></p>
      )}
      {stage === "address" && (
        <div className="account-verification">
          <SettingField
            label={t("New email")}
            htmlFor="account-new-email"
            description={t("We’ll verify both your current email and your new address.")}
          >
            <input
              className="settings-input"
              id="account-new-email"
              type="email"
              autoComplete="email"
              value={nextEmail}
              disabled={busy}
              onChange={(e) => setNextEmail(e.target.value)}
            />
          </SettingField>
          <button
            type="button"
            className="settings-button settings-button--primary"
            disabled={
              busy ||
              !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(nextEmail.trim()) ||
              nextEmail.trim().toLowerCase() === email.toLowerCase()
            }
            onClick={() => void run(begin)}
          >
            {busy ? t("Sending…") : t("Send verification code")}
          </button>
        </div>
      )}
      {(stage === "current" || stage === "new") && (
        <div className="account-verification">
          <p><Message message={"Enter the 6-digit code sent to {{value0}}."} values={{ value0: <strong>{stage === "current" ? email : nextEmail}</strong> }} /></p>
          <SettingField
            label={
              stage === "current"
                ? t("Current email verification code")
                : t("New email verification code")
            }
            htmlFor="account-email-code"
          >
            <input
              className="settings-input"
              id="account-email-code"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              value={code}
              disabled={busy}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
            />
          </SettingField>
          <button
            type="button"
            className="settings-button settings-button--primary"
            disabled={busy || code.length !== 6}
            onClick={() => void run(next)}
          >
            {busy
              ? t("Verifying…")
              : stage === "current"
                ? t("Verify and send to new email")
                : t("Verify and change email")}
          </button>
          <button
            type="button"
            className="settings-link"
            disabled={busy}
            onClick={() =>
              void run(async () => {
                if (stage === "current") await sendAccountCode(challenge);
                else await sendNewEmailCode(challenge, nextEmail.trim());
              })
            }
          ><Message message={"Resend code"} /></button>
        </div>
      )}
      {error && (
        <p role="alert" className="settings-error">
          {t(error)}
        </p>
      )}
      {stage !== "closed" && stage !== "done" && (
        <button
          type="button"
          className="settings-link"
          disabled={busy}
          onClick={() => {
            setStage("closed");
            setError("");
            setCode("");
          }}
        ><Message message={"Cancel email change"} /></button>
      )}
    </form>
  );
}
