/**
 * How one tab draws itself, in the desktop rail and in the mobile Dock alike:
 * a preset screen's own glyph, or the app's icon. Kept out of either chrome so
 * a tab looks the same wherever the person switched to it.
 */
import { Database, Library, Mail, Settings } from "lucide-react";
import { AppIcon } from "@/components/personal-apps/AppIcon";
import { iconImageUrl } from "@/components/personal-apps/computeClient";
import {
  isPresetTabKey,
  type PresetTabKey,
  type WorkspaceTab,
} from "./model";

/** What the workspace knows about one app tab; the shell resolves it. */
export type WorkspaceTabApp = {
  label: string;
  color: string | null;
  glyph: string | null;
  imagePath: string | null;
  listingIconUrl: string | null;
};

const PRESET_ICONS = {
  library: Library,
  data: Database,
  mail: Mail,
  settings: Settings,
} as const;

export function PresetGlyph({ tabKey }: { tabKey: PresetTabKey }) {
  const Icon = PRESET_ICONS[tabKey];
  return <Icon size={20} aria-hidden="true" />;
}

export default function WorkspaceTabIcon({
  tab,
  app,
}: {
  tab: WorkspaceTab;
  app: WorkspaceTabApp | null;
}) {
  if (isPresetTabKey(tab.key)) return <PresetGlyph tabKey={tab.key} />;
  return (
    <AppIcon
      name={app?.label ?? tab.ref}
      seed={tab.key}
      size={22}
      color={app?.color ?? null}
      glyph={app?.glyph ?? null}
      imageUrl={iconImageUrl(app?.imagePath ?? null)}
      listingIconUrl={app?.listingIconUrl ?? null}
    />
  );
}
