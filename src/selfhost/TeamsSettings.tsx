/**
 * Settings → Teams: the teams this person manages, and the way into one.
 *
 * Only the teams where the viewer is an owner or admin are listed. Selecting a
 * team opens it at this section's sub-path (/settings/teams/:id), drawn inside
 * the same settings layout; this list is the way back. The same screen is the
 * one the Library's team heading and the administrator's facts link reach, so
 * a team is managed in one place. A plain member needs none of it: they have
 * nothing to change and the team's apps are in the Library.
 *
 * The list stays the section's page even when it has one row: jumping straight
 * into that team would leave the person no way back to it.
 */
import { useCallback, useEffect, useState } from "react";
import { t, useLocale } from "@/i18n/locale";
import { SettingNavigationRow } from "@/components/settings/SettingsUI";
import { listSelfhostSpaces, type SelfhostSpace } from "./spacesClient";
import { teamSettingsPath } from "./teamClient";

type Load =
  | { status: "loading" }
  | { status: "error" }
  | { status: "ready"; teams: SelfhostSpace[] };

function roleLabel(role: string): string {
  return role === "owner" ? "Owner" : role === "admin" ? "Admin" : "Member";
}

export default function TeamsSettings({
  navigate,
}: {
  navigate?: (path: string) => void;
}) {
  useLocale();
  const [load, setLoad] = useState<Load>({ status: "loading" });

  const refresh = useCallback(async () => {
    setLoad({ status: "loading" });
    try {
      const spaces = await listSelfhostSpaces();
      setLoad({
        status: "ready",
        teams: spaces.filter(
          (space) => space.role === "owner" || space.role === "admin",
        ),
      });
    } catch {
      setLoad({ status: "error" });
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const open = (team: SelfhostSpace) => {
    const path = teamSettingsPath(team.organization_id);
    if (navigate) navigate(path);
    else window.location.assign(path);
  };

  // SettingsSectionPage already draws the page heading: this is its body.
  return (
    <>
      {load.status === "loading" ? (
        <p className="settings-action-row settings-action-desc--pad" role="status">
          {t("Loading teams…")}
        </p>
      ) : load.status === "error" ? (
        <div className="settings-error" role="alert">
          <span>{t("Couldn’t load your teams.")}</span>
          <button type="button" className="settings-link" onClick={() => void refresh()}>
            {t("Try again")}
          </button>
        </div>
      ) : load.teams.length === 0 ? (
        <p className="settings-empty">{t("You don’t own or administer any team.")}</p>
      ) : (
        <div className="settings-index-list">
          {load.teams.map((team) => (
            <div key={team.organization_id}>
              <SettingNavigationRow
                title={team.name}
                description={t(roleLabel(team.role))}
                onClick={() => open(team)}
              />
            </div>
          ))}
        </div>
      )}
    </>
  );
}
