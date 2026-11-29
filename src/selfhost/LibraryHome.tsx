import { useEffect, useMemo, useState } from "react";
import { useLocale } from "@/i18n/locale";
import { useExtensions } from "@/app/extensions/registry";
import type { LibraryHomeProps } from "@/app/extensions/types";
import { LibraryPane } from "@/components/personal-apps/LibraryPane";
import MyAppsPage, {
  type MyAppsSection,
} from "@/components/personal-apps/MyAppsPage";
import { useMyApps } from "@/components/personal-apps/myAppsStore";
import {
  DEFAULT_LIBRARY_ADD_SOURCES,
  type LibraryAddSource,
} from "@/components/personal-apps/addAppSources";
import { loadLibraryAddSources } from "./infoClient";
import { listSelfhostSpaces, type SelfhostSpace } from "./spacesClient";
import { teamSettingsPath } from "./teamClient";
import "./librarySpaces.css";

/**
 * The self-hosted Library: the core My Apps pane, with one section per team
 * Space under it.
 *
 * The Instances are already in the launcher store — `GET /v1/compute-instances`
 * carries `space` on the ones shared through an organization — so this screen
 * only asks which Spaces the person belongs to and splits the list. A host
 * without the Spaces route, or a person with no Spaces, renders the core
 * Library unchanged.
 *
 * Three things differ from the hosted Library, all because this installation
 * owns them: the pane has no heading of its own (the grid is the screen),
 * adding happens from the grid's last tile, carrying the ways the host enabled
 * (`GET /v1/selfhost/info` → `library.add_sources`), and a tile carries no
 * visible ⋯ button — the host's owner wants the app alone there, and the same
 * menu stays on long-press / right-click. A host that does not answer yet means
 * the installation's own import, which is what it always was.
 */
export default function SelfhostLibraryHome({
  authState = "verified",
  userId = "",
  onNavigate,
  onAdd,
  onOpenDetail,
}: LibraryHomeProps) {
  useLocale();
  const { library } = useExtensions();
  const [spaces, setSpaces] = useState<SelfhostSpace[]>([]);
  const [addSources, setAddSources] = useState<readonly LibraryAddSource[]>(
    DEFAULT_LIBRARY_ADD_SOURCES,
  );
  const cache = useMyApps();

  useEffect(() => {
    if (authState !== "verified" || !userId) {
      setSpaces([]);
      return;
    }
    let active = true;
    listSelfhostSpaces()
      .then((rows) => {
        if (active) setSpaces(rows);
      })
      .catch(() => {
        // An installation that predates Spaces has none to show; the person's
        // own apps are unaffected.
        if (active) setSpaces([]);
      });
    return () => {
      active = false;
    };
  }, [authState, userId]);

  // The host's own ways to add an app. The tile is already drawn with the
  // installation's import; this only widens it once the host has answered.
  useEffect(() => {
    if (authState !== "verified" || !userId) {
      setAddSources(DEFAULT_LIBRARY_ADD_SOURCES);
      return;
    }
    const controller = new AbortController();
    loadLibraryAddSources({ signal: controller.signal }).then((sources) => {
      if (!controller.signal.aborted) setAddSources(sources);
    });
    return () => controller.abort();
  }, [authState, userId]);

  const sections = useMemo<readonly MyAppsSection[] | undefined>(() => {
    const instances = cache.userId === userId ? cache.instances : null;
    if (spaces.length === 0 || !instances) return undefined;
    return spaces.map((space) => ({
      id: space.organization_id,
      heading: space.name,
      // The owner keeps a shared app in their own grid, where its management
      // menu is; the Space lists what the team uses but does not own.
      instances: instances.filter(
        (instance) =>
          instance.role !== "owner" &&
          instance.space?.organization_id === space.organization_id,
      ),
      // A manager of the team reaches its settings from the section heading;
      // everybody else has nothing to change and sees no way in.
      manage:
        space.role === "owner" || space.role === "admin"
          ? {
              label: "Team settings",
              onClick: () => onNavigate(teamSettingsPath(space.organization_id)),
            }
          : undefined,
    }));
  }, [cache.userId, cache.instances, spaces, userId, onNavigate]);

  return (
    <div className="home-split" data-view="my-apps">
      <LibraryPane Help={library.Help} hideTitle>
        <MyAppsPage
          onAdd={onAdd}
          onOpenDetail={onOpenDetail}
          onNavigate={onNavigate}
          authState={authState}
          userId={userId}
          sections={sections}
          addSources={addSources}
          tileMenuButton={false}
        />
      </LibraryPane>
    </div>
  );
}
