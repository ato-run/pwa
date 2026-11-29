import { useState, type ComponentType, type ReactNode } from "react";
import { CircleHelp } from "lucide-react";
import { t, useLocale } from "@/i18n/locale";
import { useExtensions } from "@/app/extensions/registry";
import type { LibraryHomeProps } from "@/app/extensions/types";
import MyAppsPage from "@/components/personal-apps/MyAppsPage";

/**
 * The Library pane: its title row and whatever fills it (the app grid, and a
 * distribution's own rows around it). Every distribution's Library is this
 * section, so the grid sits in the same place with the same chrome.
 */
export function LibraryPane({
  tabs,
  actions,
  Help,
  hideTitle = false,
  children,
}: {
  /** Replaces the plain "My Apps" title (a tab row, for instance). */
  tabs?: ReactNode;
  /** Controls at the end of the title row, after the help mark. */
  actions?: ReactNode;
  /** The help dialog behind the mark beside the title; no mark without it. */
  Help?: ComponentType<{ onClose: () => void }>;
  /**
   * Draw no "My Apps" heading — and with it, no divider — above the grid.
   * The self-hosted Library is its own installation's screen: the grid is the
   * whole pane, and a title naming it adds nothing to acting in it.
   */
  hideTitle?: boolean;
  children: ReactNode;
}) {
  useLocale();
  const [helpOpen, setHelpOpen] = useState(false);
  return (
    <section
      className="home-split-pane home-split-pane--my-apps"
      aria-label={t("My Apps")}
    >
      {helpOpen && Help ? <Help onClose={() => setHelpOpen(false)} /> : null}
      {hideTitle && !tabs && !Help && !actions ? null : (
        <div className={hideTitle ? "library-tabs-row library-tabs-row--untitled" : "library-tabs-row"}>
          {tabs ?? (hideTitle ? null : <h2 className="pane-title">{t("My Apps")}</h2>)}
          <div className="library-tabs-actions">
            {Help ? (
              <button
                type="button"
                className="pane-help"
                aria-label={t("How to use ato.run")}
                title={t("How to use ato.run")}
                aria-haspopup="dialog"
                onClick={() => setHelpOpen(true)}
              >
                <CircleHelp size={16} aria-hidden="true" />
              </button>
            ) : null}
            {actions}
          </div>
        </div>
      )}
      {children}
    </section>
  );
}

/**
 * The core Library home: the pane alone, full width. A distribution that adds
 * a second pane or tabs registers its own home built on `LibraryPane`.
 */
export default function LibraryHome({
  authState = "verified",
  userId = "",
  onNavigate,
  onAdd,
  onOpenDetail,
}: LibraryHomeProps) {
  const { library } = useExtensions();
  return (
    <div className="home-split" data-view="my-apps">
      <LibraryPane Help={library.Help}>
        <MyAppsPage
          onAdd={onAdd}
          onOpenDetail={onOpenDetail}
          onNavigate={onNavigate}
          authState={authState}
          userId={userId}
        />
      </LibraryPane>
    </div>
  );
}
