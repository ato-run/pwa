import { t, useLocale } from "@/i18n/locale";
import { Message } from "@/i18n/Message";
import { useEffect, useState } from "react";
import type { AccountAuthState } from "../auth/accountTypes";
import { updateAccountName } from "../api/accountProfileClient";
import { SaveBar, SettingField, SettingsSection } from "./settings/SettingsUI";
import { useUnsavedSettings } from "./settings/useUnsavedSettings";
import AccountImageEditor from "./settings/AccountImageEditor";
import AccountEmailEditor from "./settings/AccountEmailEditor";
interface SettingsProfileProps {
  accountState: AccountAuthState;
  onNameSaved?: (name: string) => void;
  saveName?: (name: string) => Promise<{ name: string }>;
}
export default function SettingsProfile({
  accountState,
  onNameSaved,
  saveName = updateAccountName,
}: SettingsProfileProps) {
  useLocale();
  const user =
    accountState.status === "signed_in" ? accountState.session.user : null;
  const [stored, setStored] = useState(user?.name ?? "");
  const [name, setName] = useState(stored);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  useEffect(() => {
    setStored(user?.name ?? "");
    setName(user?.name ?? "");
  }, [user?.id, user?.name]);
  const dirty = name.trim() !== stored.trim();
  const valid = name.trim().length > 0 && name.trim().length <= 80;
  const guard = useUnsavedSettings(dirty, saving);
  if (!user) return null;
  async function save() {
    if (!dirty || !valid || saving) return;
    setSaving(true);
    setError("");
    try {
      const result = await saveName(name.trim());
      setStored(result.name);
      setName(result.name);
      setSaved(true);
      onNameSaved?.(result.name);
    } catch (e) {
      setError(
        e instanceof Error ? e.message : t("Couldn’t save your name. Try again."),
      );
    } finally {
      setSaving(false);
    }
  }
  return (
    <>
      <SettingsSection
        title={t("Profile")}
        description={t("How your name appears on the apps you share.")}
      >
        <AccountImageEditor
          image={user.image}
          name={user.name || user.email || "A"}
          onChanged={() => onNameSaved?.(stored)}
        />
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void save();
          }}
        >
          <SettingField
            label={t("Display name")}
            htmlFor="settings-display-name"
            description={
              !valid ? t("Enter a name using 1–80 characters.") : undefined
            }
          >
            <input
              id="settings-display-name"
              className="settings-input"
              autoComplete="name"
              value={name}
              maxLength={80}
              disabled={saving}
              aria-invalid={!valid}
              onChange={(e) => {
                setName(e.target.value);
                setSaved(false);
                setError("");
              }}
            />
          </SettingField>
          {saved && !dirty && (
            <p className="settings-success" role="status"><Message message={"Changes saved."} /></p>
          )}
          {(dirty || error) && (
            <SaveBar
              busy={saving}
              disabled={!valid}
              error={t(error)}
              onCancel={() => {
                setName(stored);
                setError("");
              }}
              onSave={() => void save()}
            ><Message message={"Unsaved changes"} /></SaveBar>
          )}
        </form>
        <AccountEmailEditor
          email={user.email || ""}
          onChanged={() => onNameSaved?.(stored)}
        />
      </SettingsSection>
      {guard.dialog}
    </>
  );
}
