import { t, useLocale } from "@/i18n/locale";
import { Message } from "@/i18n/Message";
import { useCallback, useEffect, useId, useRef, useState } from "react";

import {
  RUNNER_DATA_STORAGE_BACKENDS,
  RunnersApiError,
  type RunnerDataDeletionReceipt,
  type RunnerDataPolicy,
  type RunnerDataStorageBackend,
  type RunnersApiClient,
} from "../api/runnersClient";
import { SettingField } from "./settings/SettingsUI";

/** Map a server/client failure onto a sentence the user can act on. */
function describeError(err: unknown): string {
  if (err instanceof RunnersApiError) {
    if (err.code === "not_found") {
      // The API flag is off (hidden 404) or the Runner is gone.
      return t("Data settings are not available for this Runner.");
    }
    if (err.code === "invalid_data_policy") {
      return t(
        "Nothing was saved. Check the retention days, the storage destination and the recovery key reference.",
      );
    }
    return err.message;
  }
  return err instanceof Error ? err.message : String(err);
}

function isBackend(value: string): value is RunnerDataStorageBackend {
  return (RUNNER_DATA_STORAGE_BACKENDS as readonly string[]).includes(value);
}

/**
 * Data & logs settings for one user-owned Runner (ato-api ISSUE-08).
 *
 * Rendered only while VITE_RUNNER_DATA_OPTIN === "true" (the parent gates it).
 * The panel writes exactly what the API validates: the data opt-in, a separate
 * log opt-in, a retention horizon, the central storage destination and a
 * recovery-key REFERENCE. What the server decided is shown back from
 * `effective` — the UI never infers a permission from its own checkboxes.
 *
 * Deletion is a REQUEST. The receipt's own note says physical erasure is not
 * guaranteed, and that statement is shown verbatim rather than replaced with a
 * promise.
 */
export default function RunnerDataPolicyPanel({
  client,
  runnerId,
}: {
  client: RunnersApiClient;
  runnerId: string;
}) {
  useLocale();
  const fieldId = useId();
  const [policy, setPolicy] = useState<RunnerDataPolicy | null>(null);
  const [optIn, setOptIn] = useState(false);
  const [logOptIn, setLogOptIn] = useState(false);
  const [retentionDays, setRetentionDays] = useState("");
  const [backend, setBackend] = useState<RunnerDataStorageBackend>("local");
  const [keyReference, setKeyReference] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<RunnerDataDeletionReceipt | null>(
    null,
  );
  const alive = useRef(true);

  const apply = useCallback((next: RunnerDataPolicy) => {
    setPolicy(next);
    setOptIn(next.opt_in);
    setLogOptIn(next.log_opt_in);
    setRetentionDays(
      next.retention_days === null ? "" : String(next.retention_days),
    );
    setBackend(isBackend(next.storage_backend) ? next.storage_backend : "local");
    setKeyReference(next.encryption_key_ref ?? "");
  }, []);

  const load = useCallback(async () => {
    setError(null);
    try {
      const next = await client.getRunnerDataPolicy(runnerId);
      if (alive.current) apply(next);
    } catch (err) {
      if (alive.current) setError(describeError(err));
    }
  }, [apply, client, runnerId]);

  useEffect(() => {
    alive.current = true;
    void load();
    return () => {
      alive.current = false;
    };
  }, [load]);

  async function save() {
    setError(null);
    let parsedRetention: number | null = null;
    const trimmedRetention = retentionDays.trim();
    if (trimmedRetention !== "") {
      const candidate = Number(trimmedRetention);
      if (!Number.isInteger(candidate) || candidate <= 0) {
        setError(t("Retention must be a positive whole number of days."));
        return;
      }
      parsedRetention = candidate;
    }
    const trimmedKey = keyReference.trim();
    setBusy(true);
    try {
      const next = await client.putRunnerDataPolicy(runnerId, {
        opt_in: optIn,
        log_opt_in: logOptIn,
        retention_days: parsedRetention,
        storage_backend: backend,
        encryption_key_ref: trimmedKey === "" ? null : trimmedKey,
      });
      if (!alive.current) return;
      apply(next);
    } catch (err) {
      if (alive.current) setError(describeError(err));
    } finally {
      if (alive.current) setBusy(false);
    }
  }

  async function requestDeletion() {
    const confirmed = window.confirm(
      t(
        "Request deletion of this Runner's data? The request is recorded, but physical erasure is not guaranteed.",
      ),
    );
    if (!confirmed) return;
    setError(null);
    setBusy(true);
    try {
      const next = await client.requestRunnerDataDeletion(runnerId);
      if (alive.current) setReceipt(next);
    } catch (err) {
      if (alive.current) setError(describeError(err));
    } finally {
      if (alive.current) setBusy(false);
    }
  }

  const effective = policy?.effective;
  const allowed = (value: boolean) => (value ? t("Allowed") : t("Not allowed"));

  return (
    <div className="settings-group">
      {effective && (
        <p className="settings-description mono">
          <Message
            message={"Central upload: {{value0}} · diagnostics: {{value1}} · backup: {{value2}}"}
            values={{
              value0: allowed(effective.allow_central_upload),
              value1: allowed(effective.allow_diagnostics),
              value2: allowed(effective.allow_backup),
            }}
          />
        </p>
      )}

      <label className="setting-toggle-row">
        <input
          id={`${fieldId}-opt-in`}
          type="checkbox"
          checked={optIn}
          onChange={(event) => setOptIn(event.currentTarget.checked)}
        />
        <span>
          <strong>
            <Message message={"Upload this Runner's run data to Ato"} />
          </strong>
          <span className="settings-description">
            <Message message={"Local execution on this Runner is always allowed."} />
          </span>
        </span>
      </label>

      <label className="setting-toggle-row">
        <input
          id={`${fieldId}-log-opt-in`}
          type="checkbox"
          checked={logOptIn}
          disabled={!optIn}
          onChange={(event) => setLogOptIn(event.currentTarget.checked)}
        />
        <span>
          <strong>
            <Message message={"Include logs and error messages"} />
          </strong>
          <span className="settings-description">
            <Message message={"Diagnostics are refused without it, even when the data opt-in is on."} />
          </span>
        </span>
      </label>

      <SettingField
        label={t("Retention (days)")}
        htmlFor={`${fieldId}-retention`}
        description={t(
          "Positive whole days, or empty for no central retention. Without it nothing is kept centrally.",
        )}
      >
        <input
          className="settings-input"
          id={`${fieldId}-retention`}
          type="number"
          min={1}
          inputMode="numeric"
          value={retentionDays}
          onChange={(event) => setRetentionDays(event.currentTarget.value)}
        />
      </SettingField>

      <SettingField
        label={t("Storage destination")}
        htmlFor={`${fieldId}-backend`}
      >
        <select
          className="settings-input"
          id={`${fieldId}-backend`}
          value={backend}
          onChange={(event) =>
            setBackend(
              isBackend(event.currentTarget.value)
                ? event.currentTarget.value
                : "local",
            )
          }
        >
          <option value="local">{t("Local only (no central copy)")}</option>
          <option value="d1">{t("Ato database")}</option>
          <option value="r2">{t("Ato object storage")}</option>
          <option value="d1_r2">
            {t("Ato database and object storage")}
          </option>
        </select>
      </SettingField>

      <SettingField
        label={t("Recovery key reference")}
        htmlFor={`${fieldId}-key-reference`}
        description={t(
          "A reference only (for example kms://… or env:NAME); the key itself is never stored. Backup needs one to be restorable.",
        )}
      >
        <input
          className="settings-input"
          id={`${fieldId}-key-reference`}
          type="text"
          autoComplete="off"
          spellCheck={false}
          placeholder="kms://… or env:NAME"
          value={keyReference}
          onChange={(event) => setKeyReference(event.currentTarget.value)}
        />
      </SettingField>

      <div className="section-actions">
        <button
          className="settings-btn"
          type="button"
          onClick={() => void save()}
          disabled={busy}
        >
          {busy ? t("Saving…") : t("Save data settings")}
        </button>
        <button
          className="settings-btn"
          type="button"
          onClick={() => void requestDeletion()}
          disabled={busy}
        >
          {t("Request data deletion")}
        </button>
      </div>

      {error && (
        <p className="settings-error" role="alert">
          {error}
        </p>
      )}

      {receipt && (
        <div className="settings-description">
          <p>
            {t("Deletion requested for {{value0}} stores.", {
              value0: receipt.stores.length,
            })}
          </p>
          <ul>
            {receipt.stores.map((store) => (
              <li key={store.store}>
                {store.store}: {store.status}
              </li>
            ))}
          </ul>
          {/* Verbatim from the API: the limit is stated, not softened. */}
          <p>{receipt.note}</p>
        </div>
      )}
    </div>
  );
}
