/**
 * The workspace on a phone: a bottom Dock of the first pinned tabs plus
 * 「すべて」, and the switch sheet that lists everything else.
 *
 * It is the same state model as the desktop rail — no mobile-only tab state.
 * The Dock is a navigation of buttons (`aria-current` marks the selected tab)
 * rather than a tablist: the content below is not one tab panel of four but a
 * whole screen, and the sheet is where every tab can be switched.
 *
 * The sheet is a modal dialog portalled out of #root: the shell is made inert
 * while it is open, Tab is trapped, Escape / the close button / the backdrop
 * close it, and focus goes back to 「すべて」. Pin/unpin and reordering live in
 * each row's menu instead of a drag, because a drag is a poor gesture inside a
 * scrolling sheet.
 */
import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type RefObject,
} from "react";
import { createPortal } from "react-dom";
import { Check, LayoutGrid, MoreHorizontal, X } from "lucide-react";
import { t, useLocale } from "@/i18n/locale";
import {
  MAIL_TAB_KEY,
  PRESET_TAB_KEYS,
  PRESET_TAB_LABELS,
  dockTabs,
  findTab,
  isPresetTabKey,
  presetTabKind,
  tabsOfGroup,
  type PresetTabKey,
  type WorkspaceState,
  type WorkspaceTab,
} from "./model";
import WorkspaceTabIcon, { type WorkspaceTabApp } from "./WorkspaceTabIcon";
import { BrowserOpenForm } from "./WorkspaceAppTab";

/** An active Library app the person has not opened as a tab yet. */
export type WorkspaceDockLibraryApp = WorkspaceTabApp & { instanceId: string };

export type WorkspaceDockProps = {
  state: WorkspaceState;
  /** What the workspace knows about an app tab; the shell resolves it. */
  appFor: (tab: WorkspaceTab) => WorkspaceTabApp | null;
  /** The Library apps that are not open as tabs, for 「その他のアプリ」. */
  libraryApps: ReadonlyArray<WorkspaceDockLibraryApp>;
  onSelect: (tab: WorkspaceTab) => void;
  onClose: (tab: WorkspaceTab) => void;
  onPin: (tab: WorkspaceTab) => void;
  onUnpin: (tab: WorkspaceTab) => void;
  onMove: (tab: WorkspaceTab, toIndex: number) => void;
  onOpenApp: (instanceId: string) => void;
  onReAddPreset: (key: PresetTabKey) => void;
};

const FOCUSABLE =
  'button:not([disabled]), a[href], input:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

function tabLabel(tab: WorkspaceTab, app: WorkspaceTabApp | null): string {
  if (isPresetTabKey(tab.key)) return t(PRESET_TAB_LABELS[tab.key]);
  return app?.label || tab.ref;
}

type SheetProps = {
  state: WorkspaceState;
  appFor: (tab: WorkspaceTab) => WorkspaceTabApp | null;
  libraryApps: ReadonlyArray<WorkspaceDockLibraryApp>;
  dialogRef: RefObject<HTMLDivElement>;
  onDismiss: () => void;
  onSelectTab: (tab: WorkspaceTab) => void;
  onCloseTab: (tab: WorkspaceTab) => void;
  onPinTab: (tab: WorkspaceTab) => void;
  onUnpinTab: (tab: WorkspaceTab) => void;
  onMoveTab: (tab: WorkspaceTab, toIndex: number) => void;
  onOpenApp: (instanceId: string) => void;
  onReAddPreset: (key: PresetTabKey) => void;
};

function WorkspaceSwitchSheet({
  state,
  appFor,
  libraryApps,
  dialogRef,
  onDismiss,
  onSelectTab,
  onCloseTab,
  onPinTab,
  onUnpinTab,
  onMoveTab,
  onOpenApp,
  onReAddPreset,
}: SheetProps) {
  useLocale();
  const [menuKey, setMenuKey] = useState<string | null>(null);
  /**
   * Whether the open row menu drops below its row. The list scrolls, and a
   * menu that rises above the list's top edge sits under the sheet's header,
   * where nothing in it can be pressed: a row in the upper half opens it
   * downwards, a row in the lower half upwards.
   */
  const [menuBelow, setMenuBelow] = useState(false);
  const titleId = "workspace-sheet-title";
  const openTabs = tabsOfGroup(state, false);
  const dockKeys = new Set(dockTabs(state).map((tab) => tab.key));
  const pinnedOthers = tabsOfGroup(state, true).filter(
    (tab) => !dockKeys.has(tab.key),
  );
  const missingPresets = PRESET_TAB_KEYS.filter(
    (key) => !findTab(state, key),
  );
  const hasOther =
    pinnedOthers.length + missingPresets.length + libraryApps.length > 0;

  const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Escape") {
      event.stopPropagation();
      if (menuKey) {
        setMenuKey(null);
        return;
      }
      onDismiss();
      return;
    }
    if (event.key !== "Tab") return;
    const focusable = Array.from(
      dialogRef.current?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? [],
    );
    if (focusable.length === 0) {
      event.preventDefault();
      dialogRef.current?.focus();
      return;
    }
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    const active = document.activeElement;
    if (event.shiftKey && (active === first || active === dialogRef.current)) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && active === last) {
      event.preventDefault();
      first.focus();
    }
  };

  const activateTab = (tab: WorkspaceTab) => {
    onSelectTab(tab);
    onDismiss();
  };

  const renderTabRow = (tab: WorkspaceTab) => {
    const app = appFor(tab);
    const label = tabLabel(tab, app);
    const selected = state.selected === tab.key;
    const group = tabsOfGroup(state, tab.pinned);
    const index = group.findIndex((entry) => entry.key === tab.key);
    return (
      <li
        key={"tab:" + tab.key}
        className="workspace-sheet-row"
        data-workspace-sheet-tab={tab.key}
      >
        <button
          type="button"
          className="workspace-sheet-switch"
          aria-current={selected ? "page" : undefined}
          onClick={() => activateTab(tab)}
        >
          <span className="workspace-sheet-icon" aria-hidden="true">
            <WorkspaceTabIcon tab={tab} app={app} />
          </span>
          <span className="workspace-sheet-label">{label}</span>
          {selected ? (
            <Check
              size={16}
              className="workspace-sheet-check"
              aria-hidden="true"
            />
          ) : null}
        </button>
        {tab.kind === "app" ? (
          <button
            type="button"
            className="workspace-sheet-action"
            aria-label={t("Close {{value0}}", { value0: label })}
            onClick={() => {
              setMenuKey(null);
              onCloseTab(tab);
              dialogRef.current?.focus();
            }}
          >
            <X size={16} aria-hidden="true" />
          </button>
        ) : null}
        <div className="workspace-sheet-menu">
          <button
            type="button"
            className="workspace-sheet-action"
            aria-label={t("More actions for {{value0}}", { value0: label })}
            aria-haspopup="menu"
            aria-expanded={menuKey === tab.key}
            onClick={(event) => {
              const row = event.currentTarget.getBoundingClientRect();
              const list = event.currentTarget
                .closest(".workspace-sheet-groups")
                ?.getBoundingClientRect();
              setMenuBelow(
                list ? row.top - list.top < list.height / 2 : false,
              );
              setMenuKey((current) => (current === tab.key ? null : tab.key));
            }}
          >
            <MoreHorizontal size={16} aria-hidden="true" />
          </button>
          {menuKey === tab.key ? (
            <div
              className={
                menuBelow
                  ? "workspace-sheet-menu-list workspace-sheet-menu-list--below"
                  : "workspace-sheet-menu-list"
              }
              role="menu"
            >
              {tab.kind === "app" && tab.ref ? (
                <BrowserOpenForm
                  instanceId={tab.ref}
                  className="workspace-sheet-menu-item"
                  role="menuitem"
                  onSubmit={() => {
                    window.setTimeout(() => setMenuKey(null), 0);
                  }}
                >
                  {t("Open in browser")}
                </BrowserOpenForm>
              ) : null}
              <button
                type="button"
                role="menuitem"
                className="workspace-sheet-menu-item"
                onClick={() => {
                  setMenuKey(null);
                  if (tab.pinned) onUnpinTab(tab);
                  else onPinTab(tab);
                }}
              >
                {tab.pinned
                  ? t("Unpin {{value0}}", { value0: label })
                  : t("Pin {{value0}}", { value0: label })}
              </button>
              {index > 0 ? (
                <button
                  type="button"
                  role="menuitem"
                  className="workspace-sheet-menu-item"
                  onClick={() => {
                    setMenuKey(null);
                    onMoveTab(tab, index - 1);
                  }}
                >
                  {t("Move left")}
                </button>
              ) : null}
              {index >= 0 && index < group.length - 1 ? (
                <button
                  type="button"
                  role="menuitem"
                  className="workspace-sheet-menu-item"
                  onClick={() => {
                    setMenuKey(null);
                    onMoveTab(tab, index + 1);
                  }}
                >
                  {t("Move right")}
                </button>
              ) : null}
            </div>
          ) : null}
        </div>
      </li>
    );
  };

  const renderPresetRow = (key: PresetTabKey) => {
    const label = t(PRESET_TAB_LABELS[key]);
    // A preset that is not on the rail has no tab to pass to the icon, but it
    // still wears the glyph it will have once it is back.
    const placeholder: WorkspaceTab = {
      key,
      kind: presetTabKind(key),
      ref: key === MAIL_TAB_KEY ? "" : key,
      pinned: true,
      order: 0,
    };
    return (
      <li
        key={"preset:" + key}
        className="workspace-sheet-row"
        data-workspace-sheet-preset={key}
      >
        <button
          type="button"
          className="workspace-sheet-switch"
          onClick={() => {
            onReAddPreset(key);
            onDismiss();
          }}
        >
          <span className="workspace-sheet-icon" aria-hidden="true">
            <WorkspaceTabIcon tab={placeholder} app={null} />
          </span>
          <span className="workspace-sheet-label">{label}</span>
        </button>
      </li>
    );
  };

  const renderLibraryRow = (app: WorkspaceDockLibraryApp) => (
    <li
      key={"library:" + app.instanceId}
      className="workspace-sheet-row"
      data-workspace-sheet-app={app.instanceId}
    >
      <button
        type="button"
        className="workspace-sheet-switch"
        onClick={() => {
          onOpenApp(app.instanceId);
          onDismiss();
        }}
      >
        <span className="workspace-sheet-icon" aria-hidden="true">
          <WorkspaceTabIcon
            tab={{
              key: app.instanceId,
              kind: "app",
              ref: app.instanceId,
              pinned: false,
              order: 0,
            }}
            app={app}
          />
        </span>
        <span className="workspace-sheet-label">{app.label}</span>
      </button>
    </li>
  );

  return createPortal(
    <div
      className="workspace-sheet-backdrop"
      role="presentation"
      onClick={(event) => {
        if (event.target === event.currentTarget) onDismiss();
      }}
    >
      <div
        ref={dialogRef}
        className="workspace-sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        onKeyDown={onKeyDown}
        data-workspace-sheet
      >
        <div className="workspace-sheet-header">
          <h2 id={titleId} className="workspace-sheet-title">
            {t("Apps")}
          </h2>
          <button
            type="button"
            className="workspace-sheet-close"
            aria-label={t("Close")}
            onClick={onDismiss}
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>
        <div className="workspace-sheet-groups">
          {openTabs.length > 0 ? (
            <section className="workspace-sheet-group">
              <h3 className="workspace-sheet-group-title">{t("Open apps")}</h3>
              <ul className="workspace-sheet-list">
                {openTabs.map((tab) => renderTabRow(tab))}
              </ul>
            </section>
          ) : null}
          {hasOther ? (
            <section className="workspace-sheet-group">
              <h3 className="workspace-sheet-group-title">{t("Other apps")}</h3>
              <ul className="workspace-sheet-list">
                {pinnedOthers.map((tab) => renderTabRow(tab))}
                {missingPresets.map((key) => renderPresetRow(key))}
                {libraryApps.map((app) => renderLibraryRow(app))}
              </ul>
            </section>
          ) : null}
        </div>
      </div>
    </div>,
    document.body,
  );
}

export default function WorkspaceDock({
  state,
  appFor,
  libraryApps,
  onSelect,
  onClose,
  onPin,
  onUnpin,
  onMove,
  onOpenApp,
  onReAddPreset,
}: WorkspaceDockProps) {
  useLocale();
  const [open, setOpen] = useState(false);
  const allButtonRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);

  // Focus in, focus restore, background inert, body scroll lock — the same
  // lifecycle the other modals in the app use. The sheet is portalled out of
  // #root, so inerting the root does not inert the dialog itself.
  useEffect(() => {
    if (!open) return;
    const rootElement = document.getElementById("root");
    rootElement?.setAttribute("inert", "");
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    dialogRef.current?.focus();
    return () => {
      rootElement?.removeAttribute("inert");
      document.body.style.overflow = previousOverflow;
      allButtonRef.current?.focus();
    };
  }, [open]);

  return (
    <>
      <nav
        className="workspace-dock"
        aria-label={t("Workspace tabs")}
        data-workspace-dock
      >
        {dockTabs(state).map((tab) => {
          const app = appFor(tab);
          const selected = state.selected === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              className="workspace-dock-item"
              aria-current={selected ? "page" : undefined}
              data-workspace-dock-key={tab.key}
              onClick={() => onSelect(tab)}
            >
              <span className="workspace-dock-icon" aria-hidden="true">
                <WorkspaceTabIcon tab={tab} app={app} />
              </span>
              <span className="workspace-dock-label">{tabLabel(tab, app)}</span>
            </button>
          );
        })}
        <button
          ref={allButtonRef}
          type="button"
          className="workspace-dock-item"
          aria-haspopup="dialog"
          aria-expanded={open}
          data-workspace-dock-all
          onClick={() => setOpen(true)}
        >
          <span className="workspace-dock-icon" aria-hidden="true">
            <LayoutGrid size={20} />
          </span>
          <span className="workspace-dock-label">{t("All")}</span>
        </button>
      </nav>
      {open ? (
        <WorkspaceSwitchSheet
          state={state}
          appFor={appFor}
          libraryApps={libraryApps}
          dialogRef={dialogRef}
          onDismiss={() => setOpen(false)}
          onSelectTab={onSelect}
          onCloseTab={onClose}
          onPinTab={onPin}
          onUnpinTab={onUnpin}
          onMoveTab={onMove}
          onOpenApp={onOpenApp}
          onReAddPreset={onReAddPreset}
        />
      ) : null}
    </>
  );
}
