import { t, useLocale, getLocale } from "@/i18n/locale";
import { Message } from "@/i18n/Message";
import { GenericAppGlyph } from "@/components/personal-apps/AppImage";
import { useContext, useEffect, useMemo, useState } from "react";
import { ChevronRight, Search } from "lucide-react";
import {
  getMcpPermission,
  listMcpPermissions,
  saveMcpPermission,
  type McpPermission,
  type McpPermissionLevel,
  type McpPermissionSummary,
} from "../api/mcpPermissionsClient";
import { ManagementOAuthError } from "../api/managementOAuthClient";
import McpPermissionEditor, { mcpLevelLabel } from "./McpPermissionEditor";
import {
  PermissionListContext,
  type PermissionListState,
} from "./settings/SettingsNavigationState";
import { SettingsPage, SaveBar } from "./settings/SettingsUI";
import { useUnsavedSettings } from "./settings/useUnsavedSettings";
export function McpPermissionList({
  instances,
  onOpen,
  searchable = true,
  remember = false,
}: {
  instances: McpPermissionSummary[];
  onOpen: (id: string) => void;
  searchable?: boolean;
  remember?: boolean;
}) {
  useLocale();
  const context = useContext(PermissionListContext);
  const [local, setLocal] = useState<PermissionListState>({
    query: "",
    filter: "all",
  });
  const { value: state, setValue: setState } =
    remember && context ? context : { value: local, setValue: setLocal };
  const filtered = instances.filter(
    (i) =>
      i.title
        .toLocaleLowerCase()
        .includes(state.query.trim().toLocaleLowerCase()) &&
      (state.filter === "all" ||
        (state.filter === "allowed"
          ? i.access_level !== "no"
          : i.access_level === "no")),
  );
  const allowed = instances.filter((i) => i.access_level !== "no").length;
  const titleCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const app of instances)
      counts.set(app.title, (counts.get(app.title) ?? 0) + 1);
    return counts;
  }, [instances]);
  return (
    <>
      {searchable && (
        <div className="mcp-permission-filters">
          <label className="permission-search">
            <Search size={18} aria-hidden />
            <input
              type="search"
              aria-label={t("Search apps")}
              placeholder={t("Search apps…")}
              value={state.query}
              onChange={(e) => setState({ ...state, query: e.target.value })}
            />
          </label>
          <div
            className="permission-filter-tabs"
            role="group"
            aria-label={t("Permission status")}
          >
            {(
              [
                { value: "all", label: "All", count: instances.length },
                { value: "allowed", label: "Allowed", count: allowed },
                {
                  value: "denied",
                  label: "Not allowed",
                  count: instances.length - allowed,
                },
              ] as const
            ).map((item) => (
              <button
                key={item.value}
                aria-pressed={state.filter === item.value}
                onClick={() => setState({ ...state, filter: item.value })}
              >
                {t(item.label)}
                <span>{item.count}</span>
              </button>
            ))}
          </div>
        </div>
      )}
      {filtered.length > 0 ? (
        <>
          <div className="permission-list-heading" aria-hidden>
            <span><Message message={"App"} /></span>
            <span><Message message={"Permission"} /></span>
          </div>
          <div className="mcp-permission-list">
            {filtered.map((i) => (
              <button
                className="mcp-permission-row"
                key={i.instance_id}
                onClick={() => onOpen(i.instance_id)}
                aria-label={t("Change permissions for {{value0}}", { value0: i.title })}
              >
                <span className="permission-app-initial" aria-hidden>
                  <GenericAppGlyph size={24} />
                </span>
                <span className="permission-app-name">
                  <strong>{i.title}</strong>
                  {!i.operations_supported && (
                    <small><Message message={"Operations unavailable"} /></small>
                  )}
                  {(titleCounts.get(i.title) ?? 0) > 1 && (
                    <small>
                      {i.created_at
                        ? new Date(i.created_at).toLocaleDateString(getLocale())
                        : t("App …{{value0}}", { value0: i.instance_id.slice(-6) })}
                    </small>
                  )}
                </span>
                <span
                  className={`permission-badge permission-badge--${i.access_level}`}
                >
                  {mcpLevelLabel(i.access_level, i)}
                </span>
                <ChevronRight size={17} aria-hidden />
              </button>
            ))}
          </div>
          <p className="settings-description permission-list-count">
            {filtered.length} {filtered.length === 1 ? t("app") : t("apps")}
          </p>
        </>
      ) : (
        <div className="settings-empty">
          <strong>
            {instances.length === 0
              ? t("No eligible apps yet.")
              : state.query ? t("No apps match{{value0}}.", { value0: ` “${state.query}”` }) : t("No apps match this filter.")}
          </strong>
          <p>
            {instances.length === 0
              ? t("Supported apps you own appear here. You can set permissions when you connect an AI or use an app.")
              : t("Try a different name or clear the filters.")}
          </p>
          {instances.length > 0 && (
            <button
              className="settings-link"
              onClick={() => setState({ query: "", filter: "all" })}
            ><Message message={"Clear filters"} /></button>
          )}
        </div>
      )}
    </>
  );
}
export default function McpPermissionsPage({
  instanceId,
  navigate,
  bare = false,
}: {
  instanceId?: string;
  navigate: (path: string) => void;
  /**
   * Render the permission content without the Settings page chrome
   * (back button + heading). Used when the caller already provides its own
   * context — the App Detail Permissions tab. Unsaved-guard behavior is
   * unchanged.
   */
  bare?: boolean;
}) {
  useLocale();
  const [instances, setInstances] = useState<McpPermissionSummary[]>([]);
  const [permission, setPermission] = useState<McpPermission | null>(null);
  const [level, setLevel] = useState<McpPermissionLevel>("no");
  const [loading, setLoading] = useState(true),
    [busy, setBusy] = useState(false),
    [loadError, setLoadError] = useState("");
  const [error, setError] = useState(""),
    [conflict, setConflict] = useState(false),
    [saved, setSaved] = useState(false),
    [reload, setReload] = useState(0);
  const dirty = !!permission && level !== permission.access_level;
  const guard = useUnsavedSettings(dirty, busy);
  useEffect(() => {
    if (window.top !== window.self) return;
    let active = true;
    setLoading(true);
    setLoadError("");
    setError("");
    setPermission(null);
    setSaved(false);
    setConflict(false);
    void (
      instanceId
        ? getMcpPermission(instanceId).then((value) => {
            if (active) {
              setPermission(value);
              setLevel(value.access_level);
            }
          })
        : listMcpPermissions().then((value) => {
            if (active) setInstances(value.instances);
          })
    )
      .catch((e) => {
        if (!active) return;
        if (e instanceof ManagementOAuthError && e.status === 401)
          navigate(
            `/sign-in?next=${encodeURIComponent(instanceId ? `/settings/permissions/${encodeURIComponent(instanceId)}` : "/settings/permissions")}`,
          );
        else setLoadError(t("Couldn’t load app permissions."));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [instanceId, navigate, reload]);
  async function save() {
    if (window.top !== window.self || !permission || busy || !dirty || conflict) return;
    setBusy(true);
    setError("");
    try {
      await saveMcpPermission(permission, level);
      setPermission({
        ...permission,
        access_level: level,
        version: permission.version + 1,
      });
      setSaved(true);
    } catch (e) {
      const isConflict = e instanceof ManagementOAuthError && e.status === 409;
      setConflict(isConflict);
      setError(
        isConflict
          ? t("The app or its permissions changed in another window. Review the latest settings before saving again.")
          : t("Couldn’t save permissions. Your changes are still here. Try again."),
      );
    } finally {
      setBusy(false);
    }
  }
  if (window.top !== window.self) return null;
  const content = (
    <>
      {loading ? (
        <p className="settings-loading" role="status"><Message message={"Loading app permissions…"} /></p>
      ) : loadError ? (
        <div className="settings-error" role="alert">
          <p>{loadError}</p>
          <button
            className="settings-link"
            onClick={() => setReload((v) => v + 1)}
          ><Message message={"Try again"} /></button>
        </div>
      ) : !instanceId ? (
        <>
          <p className="settings-description"><Message message={"These permissions apply to ChatGPT, Codex and other AI currently or later connected to this account."} /></p>
          <button
            className="settings-link"
            onClick={() => navigate("/settings/connections")}
          ><Message message={"View connected AI →"} /></button>
          <McpPermissionList
            instances={instances}
            remember
            onOpen={(id) =>
              navigate(`/settings/permissions/${encodeURIComponent(id)}`)
            }
          />
        </>
      ) : (
        permission && (
          <>
            <McpPermissionEditor
              permission={permission}
              value={level}
              disabled={busy || conflict}
              onChange={(v) => {
                setLevel(v);
                setSaved(false);
                setError("");
              }}
            />
            {saved && !dirty && (
              <p className="settings-success" role="status"><Message message={"Permissions saved. All connected AI use this shared setting."} /></p>
            )}
            {(dirty || error) && (
              <SaveBar
                busy={busy}
                disabled={conflict}
                error={
                  error ? (
                    <>
                      {t(error)}
                      {conflict && (
                        <button
                          className="settings-link"
                          onClick={() => setReload((v) => v + 1)}
                        ><Message message={"Review latest settings"} /></button>
                      )}
                    </>
                  ) : undefined
                }
                onCancel={() => {
                  if (conflict) {
                    setReload((v) => v + 1);
                    return;
                  }
                  setLevel(permission.access_level);
                  setError("");
                }}
                onSave={() => void save()}
              >
                <span className="settings-eyebrow"><Message message={"UNSAVED CHANGES"} /></span>
                {mcpLevelLabel(permission.access_level, permission)} →{" "}
                {mcpLevelLabel(level, permission)}
              </SaveBar>
            )}
          </>
        )
      )}
      {guard.dialog}
    </>
  );
  return bare ? (
    <>{content}</>
  ) : (
    <SettingsPage
      title={permission?.title ?? t("App permissions")}
      description={
        instanceId
          ? t("Control this app’s shared permission.")
          : t("Choose what connected AI can do with each app.")
      }
      onBack={() =>
        navigate(instanceId ? "/settings/permissions" : "/settings")
      }
      backLabel={instanceId ? t("App permissions") : t("Settings")}
    >
      {content}
    </SettingsPage>
  );
}
