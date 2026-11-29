/**
 * The workspace's desktop rail: the installation's presets and the apps this
 * person opened, as a vertical tab list left of the content.
 *
 * Icon-only by default; the toggle shows the names and is remembered. A mouse
 * pointer resting on the collapsed rail previews the expanded layout as an
 * overlay, so a name can be read and a tab action reached without pinning the
 * rail open; it withdraws as soon as the pointer leaves. The two groups are the
 * pinned presets and the open apps. Each tab is a real \`role="tab"\` with the
 * selected one as the only tab stop, so the arrow keys, Enter/Space, Delete and
 * the roving tab index are the standard tab pattern — plus Alt+Arrow to
 * reorder, which is the keyboard form of the drag.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { t, useLocale } from "@/i18n/locale";
import {
  ExternalLink,
  PanelLeftClose,
  PanelLeftOpen,
  Pin,
  PinOff,
  Plus,
  X,
} from "lucide-react";
import {
  DndContext,
  PointerSensor,
  TouchSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import {
  PRESET_TAB_KEYS,
  PRESET_TAB_LABELS,
  isPresetTabKey,
  orderedTabs,
  tabsOfGroup,
  type PresetTabKey,
  type WorkspaceState,
  type WorkspaceTab,
} from "./model";
import { workspaceTabDomId } from "./ids";
import WorkspaceTabIcon, { type WorkspaceTabApp } from "./WorkspaceTabIcon";
import { BrowserOpenForm } from "./WorkspaceAppTab";

/** What the rail knows about one app tab; the shell resolves it. */
export type WorkspaceRailApp = WorkspaceTabApp;

export type WorkspaceRailProps = {
  state: WorkspaceState;
  /** The app an app tab shows, or null while it is not known. */
  appFor: (tab: WorkspaceTab) => WorkspaceRailApp | null;
  onSelect: (tab: WorkspaceTab) => void;
  onClose: (tab: WorkspaceTab) => void;
  onPin: (tab: WorkspaceTab) => void;
  onUnpin: (tab: WorkspaceTab) => void;
  onMove: (tab: WorkspaceTab, toIndex: number) => void;
  onToggleExpanded: () => void;
  onReAddPreset: (key: PresetTabKey) => void;
};

/** How long a hovering pointer rests on the collapsed rail before it peeks. */
const PEEK_DELAY_MS = 120;

function tabLabel(tab: WorkspaceTab, app: WorkspaceRailApp | null): string {
  if (isPresetTabKey(tab.key)) return t(PRESET_TAB_LABELS[tab.key]);
  return app?.label || tab.ref;
}

function SortableTabRow({
  tab,
  label,
  expanded,
  selected,
  focused,
  app,
  onSelect,
  onClose,
  onPin,
  onUnpin,
  registerRef,
}: {
  tab: WorkspaceTab;
  label: string;
  expanded: boolean;
  selected: boolean;
  focused: boolean;
  app: WorkspaceRailApp | null;
  onSelect: (tab: WorkspaceTab) => void;
  onClose: (tab: WorkspaceTab) => void;
  onPin: (tab: WorkspaceTab) => void;
  onUnpin: (tab: WorkspaceTab) => void;
  registerRef: (key: string, element: HTMLButtonElement | null) => void;
}) {
  const { listeners, setNodeRef, transform, transition, isDragging } =
    useSortable({ id: tab.key });
  const className = [
    "workspace-tab-row",
    selected ? "workspace-tab-row--selected" : null,
    isDragging ? "workspace-tab-row--dragging" : null,
  ]
    .filter(Boolean)
    .join(" ");
  return (
    <div
      ref={setNodeRef}
      className={className}
      data-workspace-tab-row={tab.key}
      style={{
        transform: CSS.Transform.toString(transform),
        transition,
      }}
      {...listeners}
    >
      <button
        ref={(element) => registerRef(tab.key, element)}
        type="button"
        role="tab"
        id={workspaceTabDomId(tab.key)}
        aria-selected={selected}
        aria-label={label}
        title={label}
        tabIndex={focused ? 0 : -1}
        className={
          selected ? "workspace-tab workspace-tab--selected" : "workspace-tab"
        }
        data-workspace-tab-key={tab.key}
        onClick={() => onSelect(tab)}
      >
        <span className="workspace-tab-icon" aria-hidden="true">
          <WorkspaceTabIcon tab={tab} app={app} />
        </span>
        {expanded ? (
          <span className="workspace-tab-name">{label}</span>
        ) : null}
      </button>
      {expanded ? (
        <div className="workspace-tab-actions">
          {tab.kind === "app" && tab.ref ? (
            <BrowserOpenForm
              instanceId={tab.ref}
              className="workspace-tab-action"
              ariaLabel={t("Open {{value0}} in browser", { value0: label })}
            >
              <ExternalLink size={14} aria-hidden="true" />
            </BrowserOpenForm>
          ) : null}
          <button
            type="button"
            className="workspace-tab-action"
            aria-label={
              tab.pinned
                ? t("Unpin {{value0}}", { value0: label })
                : t("Pin {{value0}}", { value0: label })
            }
            onClick={() => (tab.pinned ? onUnpin(tab) : onPin(tab))}
          >
            {tab.pinned ? (
              <PinOff size={14} aria-hidden="true" />
            ) : (
              <Pin size={14} aria-hidden="true" />
            )}
          </button>
          {tab.kind === "app" ? (
            <button
              type="button"
              className="workspace-tab-action"
              aria-label={t("Close {{value0}}", { value0: label })}
              onClick={() => onClose(tab)}
            >
              <X size={14} aria-hidden="true" />
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function RailGroup({
  label,
  tabs,
  state,
  expanded,
  focusedKey,
  appFor,
  onSelect,
  onClose,
  onPin,
  onUnpin,
  registerRef,
}: {
  label: string;
  tabs: WorkspaceTab[];
  state: WorkspaceState;
  expanded: boolean;
  focusedKey: string;
  appFor: (tab: WorkspaceTab) => WorkspaceRailApp | null;
  onSelect: (tab: WorkspaceTab) => void;
  onClose: (tab: WorkspaceTab) => void;
  onPin: (tab: WorkspaceTab) => void;
  onUnpin: (tab: WorkspaceTab) => void;
  registerRef: (key: string, element: HTMLButtonElement | null) => void;
}) {
  if (tabs.length === 0) return null;
  return (
    <div className="workspace-rail-group" role="presentation">
      {expanded ? (
        <div className="workspace-rail-group-title">{label}</div>
      ) : null}
      <SortableContext
        items={tabs.map((tab) => tab.key)}
        strategy={verticalListSortingStrategy}
      >
        {tabs.map((tab) => {
          const app = appFor(tab);
          return (
            <SortableTabRow
              key={tab.key}
              tab={tab}
              app={app}
              label={tabLabel(tab, app)}
              expanded={expanded}
              selected={state.selected === tab.key}
              focused={focusedKey === tab.key}
              onSelect={onSelect}
              onClose={onClose}
              onPin={onPin}
              onUnpin={onUnpin}
              registerRef={registerRef}
            />
          );
        })}
      </SortableContext>
    </div>
  );
}

export default function WorkspaceRail({
  state,
  appFor,
  onSelect,
  onClose,
  onPin,
  onUnpin,
  onMove,
  onToggleExpanded,
  onReAddPreset,
}: WorkspaceRailProps) {
  useLocale();
  const ordered = useMemo(() => orderedTabs(state), [state]);
  const pinned = useMemo(() => tabsOfGroup(state, true), [state]);
  const open = useMemo(() => tabsOfGroup(state, false), [state]);
  const [focusedKey, setFocusedKey] = useState(state.selected);
  const [addOpen, setAddOpen] = useState(false);
  /** A pointer resting on the collapsed rail previews the expanded layout. */
  const [peeking, setPeeking] = useState(false);
  /** A drag keeps a peek open even when its pointer leaves the rail. */
  const [dragging, setDragging] = useState(false);
  const peekTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** Whether the pointer is over the rail; a drag may carry it outside. */
  const pointerInside = useRef(false);
  const tabRefs = useRef(new Map<string, HTMLButtonElement>());

  // Whether the names are on screen: pinned open, or previewing. The persisted
  // setting is still `state.railExpanded`; the preview is local only.
  const namesShown = state.railExpanded || peeking;

  const clearPeekTimer = useCallback(() => {
    if (peekTimer.current !== null) {
      clearTimeout(peekTimer.current);
      peekTimer.current = null;
    }
  }, []);

  // A peek belongs to this mount: an unmount takes its pending timer with it.
  useEffect(() => () => clearPeekTimer(), [clearPeekTimer]);

  // The toggle owns the remembered layout. Switching it drops a transient
  // preview, so the two widths never fight over the same rail.
  useEffect(() => {
    clearPeekTimer();
    setPeeking(false);
  }, [clearPeekTimer, state.railExpanded]);

  // A roving tab index needs exactly one tab stop, and it must exist: the tab
  // that is selected is the fallback whenever the focused one was closed.
  useEffect(() => {
    if (ordered.some((tab) => tab.key === focusedKey)) return;
    setFocusedKey(state.selected);
  }, [ordered, focusedKey, state.selected]);

  const registerRef = useCallback(
    (key: string, element: HTMLButtonElement | null) => {
      if (element) tabRefs.current.set(key, element);
      else tabRefs.current.delete(key);
    },
    [],
  );

  const focusTab = useCallback((key: string) => {
    setFocusedKey(key);
    tabRefs.current.get(key)?.focus();
  }, []);

  const onPointerEnter = (event: React.PointerEvent<HTMLElement>) => {
    // Touch has no hover: a finger resting on the rail is not a preview
    // request. "mouse", "pen" and an unset pointerType all hover.
    if (event.pointerType === "touch") return;
    pointerInside.current = true;
    clearPeekTimer();
    if (state.railExpanded) return;
    peekTimer.current = setTimeout(() => {
      peekTimer.current = null;
      setPeeking(true);
    }, PEEK_DELAY_MS);
  };

  const onPointerLeave = (event: React.PointerEvent<HTMLElement>) => {
    if (event.pointerType === "touch") return;
    pointerInside.current = false;
    clearPeekTimer();
    // A drag's pointer can leave the rail: it stays open until the drag ends.
    if (dragging) return;
    setPeeking(false);
  };

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(TouchSensor, {
      activationConstraint: { delay: 150, tolerance: 6 },
    }),
  );

  const moveWithinGroup = useCallback(
    (tab: WorkspaceTab, delta: number) => {
      const group = tabsOfGroup(state, tab.pinned);
      const from = group.findIndex((entry) => entry.key === tab.key);
      const to = from + delta;
      if (from < 0 || to < 0 || to >= group.length) return;
      onMove(tab, to);
    },
    [onMove, state],
  );

  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement | null;
    const tabElement = target?.closest?.<HTMLElement>('[role="tab"]');
    const key = tabElement?.dataset.workspaceTabKey;
    if (!key) return;
    const tab = ordered.find((entry) => entry.key === key);
    if (!tab) return;
    const index = ordered.findIndex((entry) => entry.key === key);
    const focusAt = (nextIndex: number) => {
      const next = ordered[(nextIndex + ordered.length) % ordered.length];
      if (next) focusTab(next.key);
    };
    switch (event.key) {
      case "ArrowDown":
      case "ArrowRight":
        event.preventDefault();
        if (event.altKey) moveWithinGroup(tab, 1);
        else focusAt(index + 1);
        return;
      case "ArrowUp":
      case "ArrowLeft":
        event.preventDefault();
        if (event.altKey) moveWithinGroup(tab, -1);
        else focusAt(index - 1);
        return;
      case "Home":
        event.preventDefault();
        focusAt(0);
        return;
      case "End":
        event.preventDefault();
        focusAt(ordered.length - 1);
        return;
      case "Enter":
      case " ":
        event.preventDefault();
        onSelect(tab);
        return;
      case "Delete":
        if (tab.kind === "app") {
          event.preventDefault();
          onClose(tab);
        }
        return;
      default:
        return;
    }
  };

  const onDragEnd = (event: DragEndEvent) => {
    const activeKey = String(event.active.id);
    const overKey = event.over ? String(event.over.id) : null;
    if (!overKey || overKey === activeKey) return;
    const active = ordered.find((tab) => tab.key === activeKey);
    const over = ordered.find((tab) => tab.key === overKey);
    if (!active || !over || active.pinned !== over.pinned) return;
    const group = tabsOfGroup(state, active.pinned);
    const toIndex = group.findIndex((tab) => tab.key === overKey);
    if (toIndex >= 0) onMove(active, toIndex);
  };

  const finishDrag = () => {
    setDragging(false);
    // The drag handled its own pointer: collapse only once it is over and the
    // pointer is no longer resting on the rail.
    if (!state.railExpanded && !pointerInside.current) setPeeking(false);
  };

  const handleDragEnd = (event: DragEndEvent) => {
    onDragEnd(event);
    finishDrag();
  };

  const missingPresets = PRESET_TAB_KEYS.filter(
    (key) => !state.tabs.some((tab) => tab.key === key),
  );

  const railClassName = [
    "workspace-rail",
    namesShown ? "workspace-rail--expanded" : null,
    peeking ? "workspace-rail--peek" : null,
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <nav
      className={railClassName}
      aria-label={t("Workspace tabs")}
      onKeyDown={onKeyDown}
      onPointerEnter={onPointerEnter}
      onPointerLeave={onPointerLeave}
    >
      <div className="workspace-rail-top">
        <button
          type="button"
          className="workspace-rail-toggle"
          aria-label={
            state.railExpanded ? t("Hide tab names") : t("Show tab names")
          }
          aria-expanded={state.railExpanded}
          onClick={onToggleExpanded}
        >
          {state.railExpanded ? (
            <PanelLeftClose size={20} aria-hidden="true" />
          ) : (
            <PanelLeftOpen size={20} aria-hidden="true" />
          )}
        </button>
      </div>
      <DndContext
        sensors={sensors}
        collisionDetection={closestCenter}
        onDragStart={() => setDragging(true)}
        onDragEnd={handleDragEnd}
        onDragCancel={finishDrag}
      >
        <div
          className="workspace-rail-tabs"
          role="tablist"
          aria-orientation="vertical"
          aria-label={t("Workspace tabs")}
        >
          <RailGroup
            label={t("Pinned")}
            tabs={pinned}
            state={state}
            expanded={namesShown}
            focusedKey={focusedKey}
            appFor={appFor}
            onSelect={onSelect}
            onClose={onClose}
            onPin={onPin}
            onUnpin={onUnpin}
            registerRef={registerRef}
          />
          <RailGroup
            label={t("Open apps")}
            tabs={open}
            state={state}
            expanded={namesShown}
            focusedKey={focusedKey}
            appFor={appFor}
            onSelect={onSelect}
            onClose={onClose}
            onPin={onPin}
            onUnpin={onUnpin}
            registerRef={registerRef}
          />
        </div>
      </DndContext>
      {missingPresets.length > 0 ? (
        <div className="workspace-rail-add">
          <button
            type="button"
            className="workspace-rail-toggle"
            aria-label={t("Add a tab")}
            aria-haspopup="menu"
            aria-expanded={addOpen}
            onClick={() => setAddOpen((open) => !open)}
          >
            <Plus size={20} aria-hidden="true" />
          </button>
          {addOpen ? (
            <div className="workspace-rail-add-menu" role="menu">
              {missingPresets.map((key) => (
                <button
                  key={key}
                  type="button"
                  role="menuitem"
                  className="workspace-rail-add-item"
                  onClick={() => {
                    setAddOpen(false);
                    onReAddPreset(key);
                  }}
                >
                  {t(PRESET_TAB_LABELS[key])}
                </button>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}
    </nav>
  );
}
