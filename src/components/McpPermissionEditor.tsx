import { t, useLocale } from "@/i18n/locale";
import { Message } from "@/i18n/Message";
import { Check, Minus, Plus, UsersRound } from "lucide-react";
import { AppIcon } from "@/components/personal-apps/AppIcon";
import { iconImageUrl } from "@/components/personal-apps/computeClient";
import type {
  McpPermission,
  McpPermissionLevel,
} from "../api/mcpPermissionsClient";
import {
  permissionLevels,
  mcpLevelLabel,
  enabledCapabilities,
  permissionDelta,
} from "./settings/permissionModel";
import "./McpPermissions.css";
export { MCP_LEVELS, mcpLevelLabel } from "./settings/permissionModel";
export function SharedPermissionNotice() {
  return (
    <div className="permission-shared-notice">
      <UsersRound size={20} aria-hidden />
      <div>
        <strong><Message message={"One app. A shared permission."} /></strong>
        <p><Message message={"Applies to ChatGPT, Codex and all AI currently or later connected to this account. Other apps are not affected."} /></p>
      </div>
    </div>
  );
}
export default function McpPermissionEditor({
  permission,
  value,
  onChange,
  disabled = false,
}: {
  permission: McpPermission;
  value: McpPermissionLevel;
  onChange: (value: McpPermissionLevel) => void;
  disabled?: boolean;
}) {
  useLocale();
  const enabled = enabledCapabilities(permission, value);
  const available = enabledCapabilities(permission, "full");
  const delta = permissionDelta(permission, value);
  return (
    <div className="mcp-permission-editor">
      <div className="mcp-permission-identity">
        <AppIcon
          name={permission.title}
          seed={permission.instance_id}
          size={44}
          color={permission.presentation?.icon_color}
          glyph={permission.presentation?.icon_glyph}
          imageUrl={iconImageUrl(
            permission.presentation?.icon_image_path ?? null,
          )}
          listingIconUrl={permission.presentation?.listing_icon_url}
        />
        <div>
          <strong>{permission.title}</strong>
          <p>
            <Message message={"Current permission"} />{" "}
            <span className="permission-badge">
              {mcpLevelLabel(permission.access_level, permission)}
            </span>
          </p>
        </div>
      </div>
      <SharedPermissionNotice />
      <div className="permission-editor-columns">
        <fieldset className="permission-options" disabled={disabled}>
          <legend><Message message={"Permission"} /></legend>
          {permissionLevels(permission).map((level) => (
            <label className="mcp-level" key={level.value}>
              <input
                type="radio"
                name={`mcp-level-${permission.instance_id}`}
                value={level.value}
                checked={value === level.value}
                onChange={() => onChange(level.value)}
              />
              <span>
                <strong>{t(level.title)}</strong>
                {permission.access_level === level.value && (
                  <span className="permission-current"><Message message={"Current"} /></span>
                )}
                {level.description ? <small>{t(level.description)}</small> : null}
              </span>
            </label>
          ))}
        </fieldset>
        <section className="permission-impact" aria-label={t("Permission preview")}>
          <h2><Message message={"What this enables"} /></h2>
          <ul>
            {available.map((op) => (
              <li
                key={op.id}
                className={
                  enabled.some((item) => item.id === op.id)
                    ? "is-enabled"
                    : "is-unavailable"
                }
              >
                {enabled.some((item) => item.id === op.id) ? (
                  <Check size={16} aria-hidden />
                ) : (
                  <Minus size={16} aria-hidden />
                )}
                <span>
                  {op.title}
                  <span className="sr-only">
                    {enabled.some((item) => item.id === op.id)
                      ? t(": allowed")
                      : t(": not allowed")}
                  </span>
                </span>
              </li>
            ))}
          </ul>
          {!permission.operations_supported && (
            <p className="permission-exception">
              {permission.assets_supported === true && !permission.saved_data_supported
                ? t("File access is available. Saved data and app operations are unavailable.")
                : permission.saved_data_supported
                ? t("Operations unavailable. This app currently supports saved data access only; increasing permission won’t enable operations.")
                : t("Saved data and operations are currently unavailable for this app. Increasing permission won’t enable them.")}
            </p>
          )}
          <div aria-live="polite" aria-atomic="true">
            {delta.added.length > 0 && (
              <div className="permission-delta">
                <h3><Message message={"You’re adding"} /></h3>
                <ul>
                  {delta.added.map((op) => (
                    <li key={op.id}>
                      <Plus size={15} aria-hidden />
                      {op.title}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {delta.removed.length > 0 && (
              <div className="permission-delta permission-delta--removed">
                <h3><Message message={"You’re removing"} /></h3>
                <ul>
                  {delta.removed.map((op) => (
                    <li key={op.id}>
                      <Minus size={15} aria-hidden />
                      {op.title}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
          <details>
            <summary><Message message={"View all operations ({{value0}})"} values={{ value0: permission.operations_supported
                ? permission.operations.length
                : 0 }} /></summary>
            {permission.operations_supported ? (
              permission.operations.map((op) => (
                <div className="permission-operation" key={op.id}>
                  <strong>{op.title}</strong>
                  <small>
                    {op.state_access === "read_write"
                      ? t("Change operation")
                      : t("Read-only operation")}
                  </small>
                  <p>{op.description}</p>
                </div>
              ))
            ) : (
              <p><Message message={"No app operations are currently available."} /></p>
            )}
          </details>
        </section>
      </div>
      <p className="settings-description"><Message message={"Creating apps, updating their source and deleting apps are controlled by separate connection permissions."} /></p>
      <details className="permission-technical">
        <summary><Message message={"Technical details"} /></summary>
        <dl>
          <dt><Message message={"Instance ID"} /></dt>
          <dd>{permission.instance_id}</dd>
          <dt><Message message={"Raw permission"} /></dt>
          <dd>{value}</dd>
          <dt><Message message={"Catalog reference"} /></dt>
          <dd>{permission.catalog_ref ?? t("None")}</dd>
          <dt><Message message={"Permission version"} /></dt>
          <dd>{permission.version}</dd>
        </dl>
      </details>
    </div>
  );
}
