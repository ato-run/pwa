import { t, useLocale } from "@/i18n/locale";
import { Message } from "@/i18n/Message";
import { previewNavigationTarget } from "@/app/routing/appDetailsUrl";
/**
 * `/` — My Apps.
 *
 * A home screen, not a dashboard.
 *
 * The version this replaced listed each App as a row of facts — its name, the
 * repository it came from, and an `Open` button. Three things were wrong with
 * that, and they were the same thing three times: it described how the App got
 * here rather than what it is.
 *
 *   - `github:owner/repo` under an App is not something a person needs in
 *     order to play 2048. It is where the software came from, which belongs
 *     one screen deeper.
 *   - An `Open` button next to a row implies the row is a record and the
 *     button is an action on it. On a launcher, the App IS the button.
 *   - Five Apps from the same repository read as five identical rows, which
 *     invites the question "what is different about these?" — a question about
 *     the database, not about the Apps.
 *
 * So: icons and names, with Add above the grid. Everything else moves behind
 * the menu. Hosted ato.run puts a visible ⋯ on every tile for it; the
 * self-hosted Library turns that button off (`tileMenuButton`), because its
 * owner wants the tile to carry only the app. The menu itself is the same on
 * every connection: long-press, right-click, or Shift+F10.
 *
 * ## And it draws before it fetches
 *
 * The listing lives in `myAppsStore`, not here: a launcher paints the last
 * arrangement it knew and reconciles afterwards, so returning to this screen —
 * cold start, reload, or back from Discover's expanded pane, which unmounts
 * this component — shows apps immediately instead of "Loading your apps…".
 * That loader is now only what a first-ever visit sees.
 */

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  Info,
  LayoutGrid,
  Loader2,
  MoreHorizontal,
  Plus,
  Share2,
  SquareArrowOutUpRight,
  Trash2,
  X,
} from "lucide-react";
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  TouchSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  rectSortingStrategy,
  sortableKeyboardCoordinates,
  useSortable,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";

import { AppIcon } from "@/components/personal-apps/AppIcon";
import OperatorAvatars from "@/components/personal-apps/OperatorAvatars";
import RemoveAppConfirm, { type RemoveSet } from "@/components/personal-apps/RemoveAppConfirm";
import { computeClient, iconImageUrl } from "@/components/personal-apps/computeClient";
import { groupByApp } from "@/components/personal-apps/grouping";
import type { PersonalApp } from "@/components/personal-apps/types";
import type { WorkspaceEntry } from "@/api/workspacesClient";
import {
  adoptMyAppsUser,
  clearMyApps,
  refreshMyApps,
  removeMyAppCompute,
  useMyApps,
  type MyAppsAuthState,
} from "@/components/personal-apps/myAppsStore";
import {
  applyOperatorActivities,
  expireOperatorActivities,
  visibleOperatorActivities,
  type ActiveOperatorActivity,
  type ActiveOperatorsByActorId,
} from "@/components/personal-apps/operatorActivity";
import {
  applyLayoutBy,
  moveInLayout,
  readLayout,
  writeLayout,
} from "@/components/personal-apps/homeLayout";
import { appLinkProps } from "@/components/personal-apps/openApp";
import AppOpenLink from "@/components/personal-apps/AppOpenLink";
import AddAppTile from "@/components/personal-apps/AddAppTile";
import type { LibraryAddSource } from "@/components/personal-apps/addAppSources";
import { hasCapability } from "@/app/connection";
import { useExtensions } from "@/app/extensions/registry";
import type { PresetAppDefinition } from "@/components/personal-apps/presetApps";
import { dismissPreset, readDismissedPresets } from "@/components/personal-apps/presetDismissal";
import RemovePresetConfirm from "@/components/personal-apps/RemovePresetConfirm";
import type { ShareTargetProps } from "@/app/extensions/types";

type ShareTarget = ShareTargetProps["app"];
import IOSContextMenu from "@/components/ios-context-menu/IOSContextMenu";
import { disambiguateVisibleNames, shortAppName } from "./displayIdentity";
import type { AppGroup } from "@/components/personal-apps/types";

/**
 * How often to refresh recently applied operation Actors.
 *
 * This is a launcher, not a session view: often enough that a recent
 * operation shows up while you are looking, rare enough to stay lightweight.
 */
const OPERATOR_POLL_MS = 8000;

/**
 * A preset's tile — the same visual hierarchy as a real App tile (`AppIcon`,
 * `.app-tile-name`, `.app-tile`), the same opening behaviour (`appLinkProps`
 * → new tab), and the same behaviour while arranging: it jiggles, it stops
 * being a link, and it carries a remove badge. A preset IS a normal app from
 * this screen's point of view, so being the one tile that stayed launchable
 * mid-drag made it the odd one out in the only mode where every tile is
 * supposed to be cargo.
 *
 * It has a menu, but a shorter one. App info, Share and the data picker each
 * describe a ComputeInstance, and a preset has none: there is no instance to
 * show, no data sets to choose between, and sharing a Lobby that is already
 * global to everybody is not a thing to offer. What remains is true of a
 * preset — open it, arrange the screen, take it off.
 *
 * Having NO menu was the actual defect. Edit mode is only reachable from a
 * tile's menu, so once the preset became movable and removable, an account
 * whose only tile is Plaza — the first-run state — could neither rearrange nor
 * remove the single thing it had.
 *
 * No "N online" badge. Playground's online count is same-origin to its OWN
 * app host now, so reading it from here would mean a new credentialed
 * cross-origin request from the home screen — a real cost (and a new
 * cross-origin credential path to justify) for one small number. Showing the
 * tile and opening it is what matters; the count is visible inside
 * Playground itself.
 */
function PresetTile({
  preset,
  onNavigate,
  onRemove,
  onEditHome,
  editing = false,
  disambiguator,
}: {
  disambiguator?: string;
  preset: PresetAppDefinition;
  onNavigate?: (route: string) => void;
  onRemove: (preset: PresetAppDefinition) => void;
  onEditHome: () => void;
  /** Arranging, not launching: the tile is cargo rather than a control. */
  editing?: boolean;
}) {
  useLocale();
  const openPreset = (event: React.MouseEvent<HTMLAnchorElement>) => {
    if (!onNavigate || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    onNavigate(previewNavigationTarget({ kind: "preset", id: preset.id }));
  };
  const [menuOpen, setMenuOpen] = useState(false);
  // The box the menu's foreground preview stands in for. The icon alone, not
  // the wrap around it: the wrap is what the remove badge is positioned
  // against, and hiding it would take the badge with it.
  const iconRef = useRef<HTMLSpanElement | null>(null);
  const icon = (
    <AppIcon
      name={preset.display_name}
      seed={preset.id}
      size={72}
      color={preset.icon_color}
      glyph={preset.icon_glyph}
      listingIconUrl={preset.icon_url ?? null}
    />
  );
  const face = (
    <>
      <span className="app-tile-icon-wrap">
        {/* No `owner` test, unlike an App: a preset belongs to nobody, so
            there is no one for whom removing it would be refused. */}
        {editing && preset.removable ? (
          <button
            type="button"
            className="app-tile-remove-badge"
            aria-label={t("Remove {{value0}}", { value0: preset.display_name })}
            // The badge sits on top of a drag handle. Without this, pressing
            // it starts a drag and the tap never becomes a click.
            onPointerDown={(event) => event.stopPropagation()}
            onKeyDown={(event) => event.stopPropagation()}
            onClick={(event) => {
              event.preventDefault();
              event.stopPropagation();
              onRemove(preset);
            }}
          >
            <X size={14} strokeWidth={3} aria-hidden />
          </button>
        ) : null}
        <span className="app-tile-icon-anchor" ref={iconRef}>
          {icon}
        </span>
      </span>
      <span className="app-tile-name" title={preset.display_name}>{preset.display_name}</span>
      {disambiguator ? <span className="app-tile-disambiguator">{disambiguator}</span> : null}
    </>
  );

  return (
    <div
      className="app-tile"
      data-preset-app={preset.id}
      data-editing={editing ? "true" : "false"}
    >
      <IOSContextMenu
        label={t("Actions for {{value0}}", { value0: preset.display_name })}
        open={menuOpen}
        onOpenChange={setMenuOpen}
        disabled={editing}
        previewAnchorRef={iconRef}
        preview={icon}
        content={(close) => (
          <>
            {/* The same anchor the tile itself is, so ⌘-click and "copy link
                address" behave here exactly as they do on the tile. */}
            <a
              className="ios-ctx-item"
              role="menuitem"
              {...appLinkProps(preset.url)}
              onClick={(event) => { close(); openPreset(event); }}
            >
              <Message message={"Open"} /><span className="ios-ctx-item-glyph" aria-hidden>
                <SquareArrowOutUpRight size={17} />
              </span>
            </a>
            {/* The row this menu exists for. Without it, a home screen whose
                only tile is a preset has no way into edit mode at all. */}
            <button
              type="button"
              className="ios-ctx-item"
              role="menuitem"
              onClick={() => {
                close();
                onEditHome();
              }}
            >
              <Message message={"Edit Home Screen"} /><span className="ios-ctx-item-glyph" aria-hidden>
                <LayoutGrid size={17} />
              </span>
            </button>
            {/* Last and marked destructive, so the two menus read as one menu
                with fewer rows. "Remove", not "Remove App": nothing is
                deleted, and the confirmation says so. */}
            <button
              type="button"
              className="ios-ctx-item"
              role="menuitem"
              data-destructive="true"
              onClick={() => {
                close();
                onRemove(preset);
              }}
            >
              <Message message={"Remove"} /><span className="ios-ctx-item-glyph" aria-hidden>
                <Trash2 size={17} />
              </span>
            </button>
          </>
        )}
      >
        {editing ? (
          // Not an anchor at all while arranging — the same rule the App tile
          // follows. Cancelling the click would still leave ⌘-click, middle
          // click and "open in new tab" pointing at the Lobby.
          <div className="app-tile-main">{face}</div>
        ) : (
          <a className="app-tile-main" {...appLinkProps(preset.url)} onClick={openPreset}>
            {face}
          </a>
        )}
      </IOSContextMenu>
    </div>
  );
}

function errorMessage(cause: unknown): string {
  return (cause as { message?: string })?.message || "Something went wrong.";
}

/**
 * Does the installed workspace claim this app opening?
 *
 * The self-hosted distribution opens a Library app as a tab in its workspace.
 * Only an ordinary primary click is claimed: ⌘/Ctrl-click, Shift-click,
 * middle-click and "open in new tab" must still be a real browser tab, because
 * that is the escape hatch to the app's own window. The tile's own form is
 * cancelled only when the claim actually happens, so a connection without a
 * workspace keeps submitting it.
 */
function claimWorkspaceOpen(
  event: React.MouseEvent<HTMLElement>,
  instanceId: string,
  openApp: ((instanceId: string) => void) | undefined,
): boolean {
  if (!openApp) return false;
  if (
    event.button !== 0 ||
    event.metaKey ||
    event.ctrlKey ||
    event.shiftKey ||
    event.altKey
  ) {
    return false;
  }
  event.preventDefault();
  openApp(instanceId);
  return true;
}

function AppTile({
  group,
  operators,
  onOpenDetail,
  onShare,
  onRemove,
  onEditHome,
  editing = false,
  mutable = true,
  menuButton = true,
  disambiguator,
  openApp,
}: {
  disambiguator?: string;
  group: AppGroup;
  operators: ActiveOperatorActivity[];
  onOpenDetail: (instanceId: string) => void;
  /** A distribution's workspace claims an ordinary click on the tile. */
  openApp?: (instanceId: string) => void;
  /** Absent where sharing is not part of the distribution. */
  onShare?: (group: AppGroup) => void;
  onRemove: (group: AppGroup) => void;
  onEditHome: () => void;
  /** Arranging, not launching: the tile is cargo rather than a control. */
  editing?: boolean;
  /**
   * Whether the tile draws the visible ⋯ button for its menu. The hosted
   * Library keeps it; the self-hosted Library turns it off and leaves the
   * same menu on long-press / right-click (and Shift+F10).
   */
  menuButton?: boolean;
  /**
   * Whether the session has been confirmed. While it has not, the tile still
   * opens — the App's own origin is the authority on that — but nothing that
   * CHANGES the App is offered, because the API would refuse it.
   */
  mutable?: boolean;
}) {
  useLocale();
  const [menuOpen, setMenuOpen] = useState(false);
  // See `PresetTile`: the icon alone is the menu preview's anchor.
  const iconRef = useRef<HTMLSpanElement | null>(null);
  // The one to resume. An App with several sets of data still opens with one
  // tap — it opens the one you used last, which is what a launcher is for.
  const resume = group.instances[0];

  // Both an ownership test and a session test: the rows this gates all ask
  // the server to change something, and a not-yet-confirmed session cannot.
  const owner = resume.role === "owner" && mutable;

  const icon = (
    <AppIcon
      name={group.display_name}
      seed={group.compute_id}
      size={72}
      color={group.icon_color}
      glyph={group.icon_glyph}
      imageUrl={iconImageUrl(group.icon_image_path)}
      listingIconUrl={group.listing_icon_url}
    />
  );

  const tileFace = (
    <>
      <span className="app-tile-icon-wrap">
        {/* Only while arranging, and only for an App that is yours to delete.
            An editor is using somebody else's App: the badge would offer an
            action the API refuses, which is worse than not offering it. */}
        {editing && owner ? (
          <button
            type="button"
            className="app-tile-remove-badge"
            aria-label={t("Remove {{value0}}", { value0: group.display_name })}
            // The badge sits on top of a drag handle. Without this, pressing
            // it starts a drag and the tap never becomes a click.
            onPointerDown={(event) => event.stopPropagation()}
            onKeyDown={(event) => event.stopPropagation()}
            onClick={(event) => {
              event.preventDefault();
              event.stopPropagation();
              onRemove(group);
            }}
          >
            <X size={14} strokeWidth={3} aria-hidden />
          </button>
        ) : null}
        <span className="app-tile-icon-anchor" ref={iconRef}>
          {icon}
        </span>
        {operators.length > 0 ? (
          <OperatorAvatars activities={operators} />
        ) : null}
      </span>
      <span className="app-tile-name" title={group.display_name}>{shortAppName(group.display_name, resume.default_display_name)}</span>
      {disambiguator ? <span className="app-tile-disambiguator">{disambiguator}</span> : null}
    </>
  );


  return (
    <div className="app-tile" data-editing={editing ? "true" : "false"}>
      <IOSContextMenu
        label={t("Actions for {{value0}}", { value0: group.display_name })}
        open={menuOpen}
        onOpenChange={setMenuOpen}
        disabled={editing}
        previewAnchorRef={iconRef}
        preview={icon}
        content={(close) => (
          <>
            <AppOpenLink
              app={resume}
              className="ios-ctx-item"
              role="menuitem"
              onClick={(event) => {
                // A workspace tab needs no browser form; the menu can go now.
                if (claimWorkspaceOpen(event, resume.instance_id, openApp)) {
                  close();
                  return;
                }
                // Otherwise close one task later, not inside this click: the
                // self-hosted open is a form POST, and the browser reads that
                // form at the END of the click. Unmounting the menu here would
                // take the form out of the document first and cancel the new
                // tab.
                window.setTimeout(close, 0);
              }}
            >
              {t("Open")}
              <span className="ios-ctx-item-glyph" aria-hidden>
                <SquareArrowOutUpRight size={17} />
              </span>
            </AppOpenLink>
            <button
              type="button"
              className="ios-ctx-item"
              role="menuitem"
              onClick={() => {
                close();
                onOpenDetail(resume.instance_id);
              }}
            >
              <Message message={"App info"} /><span className="ios-ctx-item-glyph" aria-hidden>
                <Info size={17} />
              </span>
            </button>
            {/* Only for an App you own. An editor is using somebody else's
                app, and re-sharing it would make the owner's decision about
                who is in it unenforceable one hop later — the API refuses
                this, and offering a button that always fails would be worse
                than not offering it. */}
            {owner && onShare ? (
              <button
                type="button"
                className="ios-ctx-item"
                role="menuitem"
                onClick={() => {
                  close();
                  onShare(group);
                }}
              >
                <Message message={"Share"} /><span className="ios-ctx-item-glyph" aria-hidden>
                  <Share2 size={17} />
                </span>
              </button>
            ) : null}
            {/* Offered to everyone, owner or not: rearranging is about this
                person's own home screen, not about the App. Sits above the
                destructive row so the list still ends with Remove App. */}
            <button
              type="button"
              className="ios-ctx-item"
              role="menuitem"
              onClick={() => {
                close();
                onEditHome();
              }}
            >
              <Message message={"Edit Home Screen"} /><span className="ios-ctx-item-glyph" aria-hidden>
                <LayoutGrid size={17} />
              </span>
            </button>
            {/* Last, and marked destructive, so the row that deletes is never
                the one a thumb lands on by momentum. Owner only: removing an
                App destroys everyone's access to it, which is not a decision
                that belongs to somebody who was merely let in — and the API
                refuses it anyway. */}
            {owner ? (
              <button
                type="button"
                className="ios-ctx-item"
                role="menuitem"
                data-destructive="true"
                onClick={() => {
                  close();
                  onRemove(group);
                }}
              >
                <Message message={"Remove App"} /><span className="ios-ctx-item-glyph" aria-hidden>
                  <Trash2 size={17} />
                </span>
              </button>
            ) : null}
          </>
        )}
      >
        {/*
          An anchor, not a button with a handler: the App owns the whole page
          at its own origin, so this must behave like a link — middle-click,
          ⌘-click and "copy link address" all have to work, because
          bookmarking the App is what this product wants people to end up
          with.

          With one set of data the tap resumes, exactly as before. With
          several it asks which — the href still points at the one it would
          have resumed, so a copied link is still useful.
        */}
        {editing ? (
          // Not an anchor at all while arranging. Cancelling the click on a
          // live link would still leave ⌘-click, middle-click and "open in
          // new tab" pointing at the App — the tile is being moved, so it
          // must not BE a link in the first place.
          //
          // Deliberately NOT `aria-hidden`: the remove badge lives inside
          // this element, and hiding the subtree would take the one control
          // on the tile away from assistive tech (and from any name-based
          // query) while leaving it visible on screen.
          <div className="app-tile-main">{tileFace}</div>
        ) : (
          <AppOpenLink
            app={resume}
            className="app-tile-main"
            onClick={(event) =>
              claimWorkspaceOpen(event, resume.instance_id, openApp)
            }
          >
            {tileFace}
          </AppOpenLink>
        )}
      </IOSContextMenu>
      {/* The tile used to be a bare link: its menu (Open · App info · Share ·
          Edit Home Screen · Remove App) was reachable only by long-press or
          right-click, which nobody discovers. This is that same menu, one
          visible control away — the smallest affordance that makes remove and
          rearrange reachable without inventing a new flow. The self-hosted
          Library hides it (`menuButton`): the button is absolutely positioned,
          so no space is reserved for it and its absence leaves the tile with
          only the app. */}
      {!editing && owner && menuButton ? (
        <button
          type="button"
          className="app-tile-menu"
          aria-label={t("Actions for {{value0}}", { value0: group.display_name })}
          aria-haspopup="menu"
          onClick={() => setMenuOpen(true)}
        >
          <MoreHorizontal size={16} aria-hidden />
        </button>
      ) : null}
    </div>
  );
}

/**
 * A distribution's own grouping of Library apps, drawn under the person's own
 * ones. The self-hosted Library uses it for the team Spaces the host shares
 * Instances through: those Instances leave the My Apps grid and appear under
 * their Space's heading instead.
 */
export type MyAppsSection = {
  id: string;
  /** The Space's name — what the section is headed with. */
  heading: string;
  instances: PersonalApp[];
  /**
   * The way a viewer who manages this Space reaches its settings. Absent for
   * everybody else, and absent for a Space that has no settings screen at all.
   */
  manage?: { label: string; onClick: () => void };
};

/**
 * One App shared through a team Space.
 *
 * The same icon, name and open flow as a Library tile — opening a Space's App
 * is the same act as opening one's own — but no arrangement or ownership menu:
 * the grid being arranged is the person's own, and the App is not theirs.
 */
function SpaceAppTile({ group }: { group: AppGroup }) {
  useLocale();
  const { library } = useExtensions();
  const app = group.instances[0];
  return (
    <div className="app-tile">
      <AppOpenLink
        app={app}
        className="app-tile-main"
        onClick={(event) =>
          claimWorkspaceOpen(event, app.instance_id, library.openApp)
        }
      >
        <span className="app-tile-icon-wrap">
          <span className="app-tile-icon-anchor">
            <AppIcon
              name={group.display_name}
              seed={group.compute_id}
              size={72}
              color={group.icon_color}
              glyph={group.icon_glyph}
              imageUrl={iconImageUrl(group.icon_image_path)}
              listingIconUrl={group.listing_icon_url}
            />
          </span>
        </span>
        <span className="app-tile-name" title={group.display_name}>
          {shortAppName(group.display_name, app.default_display_name)}
        </span>
      </AppOpenLink>
    </div>
  );
}

/**
 * The draggable wrapper around a tile.
 *
 * Two transforms are in play while arranging — dnd-kit's translate, which
 * follows the finger, and the edit-mode jiggle — and they cannot share a node:
 * whichever is written second wins, so the tile would either stop following
 * the pointer or stop jiggling. This element owns the translate and NOTHING
 * else; the jiggle lives on `.app-tile` inside it.
 *
 * No `DragOverlay`: the real tile moves. The context-menu work already
 * established that cloning a live subtree into a portal and expecting it to
 * lay out identically in a different containing block does not hold up.
 */
function SortableAppTile({
  id,
  index,
  label,
  children,
}: {
  id: string;
  /** Only to stagger the jiggle, so the grid does not pulse as one object. */
  index: number;
  /** The App's name, for the drag handle's own accessible name. */
  label: string;
  children: ReactNode;
}) {
  useLocale();
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id });

  return (
    <div
      ref={setNodeRef}
      className="app-tile-sortable"
      data-dragging={isDragging ? "true" : "false"}
      style={{
        transform: CSS.Transform.toString(transform),
        transition,
        ["--app-tile-index" as string]: index,
        // Above its neighbours while moving, so it is never drawn underneath
        // a tile it is passing over.
        zIndex: isDragging ? 2 : undefined,
      }}
      {...attributes}
      // dnd-kit makes this element the drag handle: `attributes` give it
      // role="button" and a tab stop. Naming it explicitly matters, because
      // its name would otherwise be built from its contents — which include
      // the remove badge — and a screen reader would announce the tile as
      // "Remove Alpha Alpha".
      aria-label={t("{{value0}}, drag to rearrange", { value0: label })}
      {...listeners}
    >
      {children}
    </div>
  );
}

/**
 * One thing the home screen can draw and arrange.
 *
 * Presets and Apps share a grid and a single saved order, but they are not
 * the same kind of thing: an App is a ComputeInstance with data behind it, a
 * preset is a link to something that exists once for everybody. Keeping them
 * in one discriminated union — rather than giving the preset a fake
 * `compute_id` so it could pass as an App — is what stops a preset id from
 * ever reaching `computeClient.removeApp`.
 */
type HomeTile =
  | { kind: "app"; id: string; group: AppGroup }
  | { kind: "preset"; id: string; preset: PresetAppDefinition };

/**
 * One Workspace reference, drawn with the same tile markup as an App.
 *
 * A reference is not owned software: there is no remove menu, no reorder and
 * no instance lifecycle here. Clicking it opens what already exists.
 */
const normalizeAppUrl = (value: string) =>
  value.trim().replace(/\/+$/, "").toLowerCase();

/**
 * One Space reference, drawn with the same App Card as My Apps.
 *
 * The icon comes from the same AppIcon resolver: when the reference points at
 * an Instance the person already has, that Instance's own colour / glyph /
 * picture is used, so the same app looks identical in both places. External
 * links without an Instance fall back to the same drawn glyph, not a big
 * arrow; the little arrow beside the label only says "opens elsewhere".
 */
function WorkspaceTile({
  entry,
  icon,
  onNavigate,
  disambiguator,
}: {
  disambiguator?: string;
  entry: WorkspaceEntry;
  icon?: PersonalApp | null;
  onNavigate?: (route: string) => void;
}) {
  const open = () => {
    if (/^https?:\/\//i.test(entry.ref)) {
      window.open(entry.ref, "_blank", "noopener,noreferrer");
      return;
    }
    onNavigate?.(entry.ref);
  };
  return (
    <button
      type="button"
      className="app-tile"
      data-workspace-entry={entry.kind}
      onClick={open}
    >
      <span className="app-tile-icon-wrap">
        <span className="app-tile-icon-anchor">
          <AppIcon
            name={icon?.display_name ?? entry.label}
            seed={icon?.compute_id ?? entry.id}
            size={72}
            color={icon?.icon_color}
            glyph={icon?.icon_glyph}
            imageUrl={iconImageUrl(icon?.icon_image_path ?? null)}
            listingIconUrl={icon?.listing_icon_url ?? null}
          />
        </span>
      </span>
      <span className="app-tile-name" title={entry.label}>
        {entry.label}
        {entry.kind === "external" ? (
          <span className="app-tile-external" aria-hidden="true"> ↗</span>
        ) : null}
      </span>
      {disambiguator ? <span className="app-tile-disambiguator">{disambiguator}</span> : null}
    </button>
  );
}

export default function MyAppsPage({
  onAdd,
  onOpenDetail,
  onNavigate,
  currentPrincipalId = "",
  authState = "verified",
  userId = "",
  workspace = null,
  sections = undefined,
  addSources = undefined,
  tileMenuButton = true,
}: {
  onAdd?: () => void;
  onOpenDetail: (instanceId: string) => void;
  onNavigate?: (route: string) => void;
  currentPrincipalId?: string;
  /**
   * Whether the session check has answered yet. Defaults to `verified` so a
   * caller that renders this screen only once it knows behaves as it did.
   */
  authState?: MyAppsAuthState;
  /** Whose apps to cache under. Empty until the session says. */
  userId?: string;
  /**
   * Workspace mode. The same screen, grid and tile styles as My Apps; only the
   * source of the tiles changes. A Workspace holds references, so these tiles
   * open an existing Instance or route instead of describing owned apps.
   */
  workspace?: {
    entries: WorkspaceEntry[];
    loading?: boolean;
    failed?: boolean;
  } | null;
  /**
   * A distribution's own groupings drawn under the My Apps grid. The listed
   * Instances are moved out of the grid into their section, so an App shared
   * through a Space is not also a tile of the person's own.
   */
  sections?: readonly MyAppsSection[];
  /**
   * The ways this Library offers to add an app. Only the self-hosted Library
   * passes it: on that host "Add app" is the grid's last tile, and the ways
   * are whatever the administrator enabled. The hosted Library leaves it
   * undefined and keeps its heading and the button beside the grid.
   */
  addSources?: readonly LibraryAddSource[];
  /**
   * Whether an App tile draws the visible ⋯ button — the one-click way into
   * the menu that long-press / right-click also opens. Hosted ato.run keeps
   * it (the default). The self-hosted Library turns it off: its owner asked
   * for tiles that carry only the app, and the menu stays reachable by
   * gesture and by Shift+F10.
   */
  tileMenuButton?: boolean;
}) {
  useLocale();
  const { library } = useExtensions();
  // A distribution's workspace opens an app as a tab; without one the tile
  // keeps its own open (link or form POST).
  const openApp = library.openApp;
  // Sharing needs both the distribution's flow and an API that serves it.
  const Share = hasCapability("sharing") ? library.Share : undefined;
  const InfoLinks = library.InfoLinks;
  const EmptyLinks = library.EmptyLinks;
  // One-step removal deletes the app and every set of its data. Without it,
  // removal is the staged flow in the app's settings (data first, then app).
  const removesInOneStep = hasCapability("app_removal");
  const cache = useMyApps();
  const cacheIsCurrent = authState === "verified" && !!userId && cache.userId === userId;
  const visibleInstances = cacheIsCurrent ? cache.instances : null;
  const workspaceMode = workspace !== null;
  /** Instances that belong to one of the sections rather than the My Apps grid. */
  const sectionInstanceIds = useMemo(
    () =>
      new Set(
        (sections ?? []).flatMap((section) =>
          section.instances.map((instance) => instance.instance_id),
        ),
      ),
    [sections],
  );
  const ownInstances = useMemo(
    () =>
      visibleInstances?.filter(
        (instance) => !sectionInstanceIds.has(instance.instance_id),
      ) ?? null,
    [visibleInstances, sectionInstanceIds],
  );
  /**
   * The tiles. Derived from the store rather than owned here, so the grid does
   * not go back to `null` when this component remounts.
   */
  const groups = useMemo<AppGroup[] | null>(
    () => (workspaceMode || !ownInstances ? null : groupByApp(ownInstances)),
    [ownInstances, workspaceMode],
  );
  /** A section with nothing in it is not drawn: a heading is not content. */
  const sectionGroups = useMemo(
    () =>
      (sections ?? [])
        .map((section) => ({
          id: section.id,
          heading: section.heading,
          groups: groupByApp(section.instances),
          manage: section.manage,
        }))
        .filter((section) => section.groups.length > 0),
    [sections],
  );
  /** Something THIS screen did and failed at — a removal, a new data set. */
  const [error, setError] = useState<string | null>(null);
  const [sharing, setSharing] = useState<ShareTarget | null>(null);
  // Recent successful operation Actors, keyed by App and then actor id.
  // Connections and presence are deliberately not part of this state.
  const [activeOperatorsByActorId, setActiveOperatorsByActorId] = useState<
    Map<string, ActiveOperatorsByActorId>
  >(new Map());
  // The App being removed, and what each of its sets holds. The previews are
  // fetched only once somebody has actually asked to remove: a home screen
  // must not read every App's data just in case.
  const [removing, setRemoving] = useState<AppGroup | null>(null);
  const [removeSets, setRemoveSets] = useState<RemoveSet[]>([]);
  const [removeBusy, setRemoveBusy] = useState(false);
  const [editing, setEditing] = useState(false);
  /**
   * The manual arrangement, or `null` while there has never been one.
   *
   * `null` is not the same as "empty": while it is null the screen shows
   * `groupByApp()`'s recent order, and entering edit mode does not change
   * that. Only a real rearrangement writes an order, which is what stops the
   * act of looking at the editor from silently freezing today's order forever.
   */
  const [layout, setLayout] = useState<string[] | null>(() => readLayout());
  /**
   * Presets this person has taken off their screen.
   *
   * Held in state rather than read from storage at render time so that
   * removing one repaints immediately; storage is only the durable copy.
   */
  const [dismissedPresets, setDismissedPresets] = useState<string[]>(() =>
    readDismissedPresets(),
  );
  /** The preset awaiting its (non-destructive) confirmation, if any. */
  const [removingPreset, setRemovingPreset] =
    useState<PresetAppDefinition | null>(null);

  /**
   * Re-read the listing now.
   *
   * Forced: every caller is somebody who just changed something and is
   * entitled to see the server agree, rather than to wait out the coalescing
   * window a background revalidation uses.
   */
  const load = useCallback(async () => {
    setError(null);
    await refreshMyApps({ force: true });
  }, []);

  // Claim the cache for whoever the session turned out to be. A different
  // account's tiles leave the screen here, before anything is fetched;
  // signing out erases them.
  useEffect(() => {
    if (authState === "signed_out") {
      clearMyApps();
      return;
    }
    if (authState === "verified" && userId) adoptMyAppsUser(userId);
  }, [authState, userId, workspaceMode]);

  /**
   * Background revalidation.
   *
   * Deliberately not a poll: the listing of software a person owns does not
   * change by the second, and `refreshMyApps` coalesces these signals — which
   * overlap heavily when a backgrounded tab is restored — into one request.
   *
   * Wait for a verified account so a pending cookie change cannot put one
   * person's response into a different person's cache.
   */
  useEffect(() => {
    if (authState !== "verified" || !userId) return;
    void refreshMyApps();
    const revalidate = () => {
      if (document.visibilityState === "hidden") return;
      void refreshMyApps();
    };
    document.addEventListener("visibilitychange", revalidate);
    window.addEventListener("pageshow", revalidate);
    window.addEventListener("online", revalidate);
    return () => {
      document.removeEventListener("visibilitychange", revalidate);
      window.removeEventListener("pageshow", revalidate);
      window.removeEventListener("online", revalidate);
    };
  }, [authState, userId]);

  /**
   * Every tile the grid can draw, before this person's arrangement.
   *
   * Presets come first so that a home screen nobody has rearranged still
   * reads the way it always did. Once there IS an arrangement they are just
   * tiles like any other, and can sit wherever they were dragged.
   */
  const tiles = useMemo<HomeTile[]>(() => {
    const hidden = new Set(dismissedPresets);
    const presetTiles: HomeTile[] = (library.presets?.() ?? [])
      .filter((preset) => !hidden.has(preset.id))
      .map((preset) => ({ kind: "preset", id: preset.id, preset }));
    const appTiles: HomeTile[] = (groups ?? []).map((group) => ({
      kind: "app",
      id: group.compute_id,
      group,
    }));
    return [...presetTiles, ...appTiles];
  }, [groups, dismissedPresets, library]);

  /** What the grid actually draws: grouping's rule, then this person's order. */
  const ordered = useMemo(
    () => applyLayoutBy(tiles, layout, (tile) => tile.id),
    [tiles, layout],
  );

  const tileDisambiguators = useMemo(() => disambiguateVisibleNames(ordered.map(tile => ({
    id: tile.id, name: tile.kind === "preset" ? tile.preset.display_name : shortAppName(tile.group.display_name, tile.group.instances[0]?.default_display_name),
  }))), [ordered]);
  const workspaceDisambiguators = useMemo(() => disambiguateVisibleNames((workspace?.entries ?? []).map(entry => ({ id: entry.id, name: entry.label }))), [workspace?.entries]);

  const anyModalOpen =
    removing !== null ||
    removingPreset !== null ||
    sharing !== null;

  // Escape leaves edit mode — but a modal on top of it owns Escape first,
  // otherwise dismissing a remove confirmation would also throw away the
  // editing session behind it.
  useEffect(() => {
    if (!editing || anyModalOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setEditing(false);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [editing, anyModalOpen]);

  const gridRef = useRef<HTMLDivElement>(null);
  const sensors = useSensors(
    useSensor(PointerSensor, {
      // A few pixels of slop so a tap on the remove badge is not read as the
      // start of a drag.
      activationConstraint: { distance: 6 },
    }),
    useSensor(TouchSensor, {
      // Touch has no hover and no separate button: without a short hold, every
      // attempt to SCROLL the grid would pick a tile up instead.
      activationConstraint: { delay: 160, tolerance: 8 },
    }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    }),
  );

  const onDragEnd = useCallback(
    (event: DragEndEvent) => {
      const { active, over } = event;
      if (!over || active.id === over.id) return;
      // Taken from what is ON SCREEN, not from storage. Before the first drag
      // there is nothing in storage, and the order being rearranged is
      // grouping's — persisting that snapshot here is exactly what turns it
      // into this person's arrangement, at the moment they arranged it.
      const displayed = ordered.map((tile) => tile.id);
      const next = moveInLayout(displayed, String(active.id), String(over.id));
      setLayout(next);
      writeLayout(next);
    },
    [ordered],
  );

  // Read what each set holds while the confirmation is already on screen, so
  // the question appears immediately and fills in. A set that cannot be read
  // is shown as unreadable rather than as empty — removing still deletes it.
  useEffect(() => {
    if (!removing) return;
    const owned = removing.instances.filter(
      (instance) => instance.role === "owner",
    );
    setRemoveSets(
      owned.map((instance) => ({
        instance,
        preview: null,
        pending: true,
        failed: false,
      })),
    );
    let cancelled = false;
    for (const instance of owned) {
      void computeClient
        .readData(instance.instance_id)
        .then((result) => {
          if (cancelled) return;
          setRemoveSets((current) =>
            current.map((set) =>
              set.instance.instance_id === instance.instance_id
                ? { ...set, preview: result.data, pending: false }
                : set,
            ),
          );
        })
        .catch(() => {
          if (cancelled) return;
          setRemoveSets((current) =>
            current.map((set) =>
              set.instance.instance_id === instance.instance_id
                ? { ...set, pending: false, failed: true }
                : set,
            ),
          );
        });
    }
    return () => {
      cancelled = true;
    };
  }, [removing]);

  // Poll while the tab is actually being looked at. Operator activity is
  // decoration, and polling a hidden tab would spend requests drawing
  // something nobody is watching.
  useEffect(() => {
    if (workspaceMode || !hasCapability("operator_activity")) return;
    let cancelled = false;
    let timer: number | null = null;

    const tick = async () => {
      if (document.visibilityState !== "visible") return;
      try {
        const { instances } = await computeClient.operators();
        if (cancelled) return;
        const next = new Map<string, ActiveOperatorsByActorId>();
        for (const entry of instances) {
          const current = next.get(entry.compute_id) ?? new Map();
          next.set(
            entry.compute_id,
            applyOperatorActivities(current, entry.operators),
          );
        }
        setActiveOperatorsByActorId(
          new Map(
            Array.from(next.entries()).map(([computeId, activities]) => [
              computeId,
              expireOperatorActivities(activities, Date.now()),
            ]),
          ),
        );
      } catch {
        // Decoration. A failed refresh leaves the last activity in place,
        // while the next render/poll still applies its activity TTL.
        setActiveOperatorsByActorId((current) => {
          const next = new Map<string, ActiveOperatorsByActorId>();
          for (const [computeId, activities] of current) {
            next.set(
              computeId,
              expireOperatorActivities(activities, Date.now()),
            );
          }
          return next;
        });
      }
    };

    const schedule = () => {
      timer = window.setTimeout(async () => {
        await tick();
        if (!cancelled) schedule();
      }, OPERATOR_POLL_MS);
    };

    void tick();
    schedule();
    const onVisible = () => void tick();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      cancelled = true;
      if (timer !== null) window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);

  /**
   * What the person is told went wrong.
   *
   * `error` is something they just tried. A cache error only reaches this
   * banner when there is nothing on screen at all — with tiles up, a failed
   * refresh is the footnote below, not the headline.
   */
  const blockingError = error ?? (cacheIsCurrent && groups === null ? cache.error : null);
  const stale =
    groups !== null && cache.error !== null && authState !== "pending";
  /** Mutations wait for the session; opening and arranging do not. */
  const mutable = authState === "verified";

  /**
   * Where adding lives. Hosted: a button beside the grid. Self-hosted: a tile
   * in it, carrying the ways the host enabled — so there is no button here and
   * no title row to hold one.
   */
  const addTile = addSources && onAdd ? { sources: addSources, onImport: onAdd } : null;
  const orderLabelShown = (workspace ? workspace.entries.length > 0 : ordered.length > 0) && library.orderLabel !== false;
  const actions = orderLabelShown || InfoLinks || (onAdd && !addTile) ? <div className="library-action-row">
    <div className="library-action-info">
      {orderLabelShown ? <span className="library-order"><Message message={workspace ? "Space order" : layout ? "Custom order" : "Default order"} /></span> : null}
      {InfoLinks ? <InfoLinks /> : null}
    </div>
    {onAdd && !addTile ? <button type="button" className="library-add-action" onClick={onAdd}><Plus size={16} aria-hidden="true" /><Message message="Add App" /></button> : null}
  </div> : null;

  if (workspace) {
    const iconByUrl = new Map<string, PersonalApp>();
    for (const instance of visibleInstances ?? []) {
      iconByUrl.set(normalizeAppUrl(instance.app_url), instance);
    }
    return (
      <div className="home-screen">
        {actions}
        {workspace.failed ? (
          <p className="home-screen-stale" role="status">
            <Message message={"The Space could not be loaded."} />
          </p>
        ) : workspace.loading ? (
          <p className="home-screen-loading">
            <Loader2 size={16} className="personal-apps-spin" aria-hidden />
            <Message message={"Loading your apps…"} />
          </p>
        ) : workspace.entries.length === 0 ? (
          <p className="home-screen-loading">
            <Message message={"No apps in this Space yet."} />
          </p>
        ) : (
          <div className="app-grid" data-testid="workspace-app-grid">
            {workspace.entries.map((entry) => (
              <WorkspaceTile
                disambiguator={workspaceDisambiguators.get(entry.id)}
                key={entry.id}
                entry={entry}
                icon={iconByUrl.get(normalizeAppUrl(entry.ref)) ?? null}
                onNavigate={onNavigate}
              />
            ))}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="home-screen" data-editing={editing ? "true" : "false"}>
      {!editing ? actions : null}
      {/* The way out. iOS puts Done where the eye already is at the top of the
          screen; Escape does the same thing on a keyboard. */}
      {editing ? (
        <div className="home-screen-editbar">
          <span className="home-screen-editbar-hint"><Message message={"Drag to rearrange"} /></span>
          <button
            type="button"
            className="home-screen-done"
            onClick={() => setEditing(false)}
          ><Message message={"Done"} /></button>
        </div>
      ) : null}

      {blockingError ? (
        <div className="wizard-alert wizard-alert--danger" role="alert">
          {blockingError}
        </div>
      ) : null}

      {/* The apps on screen are real, just possibly a few minutes old. Said
          quietly and without an action: the next revalidation will fix it, and
          a launcher that shouts about a blinked request is worse than one that
          keeps working. */}
      {stale ? (
        <p className="home-screen-stale" role="status"><Message message={"Couldn’t refresh your apps."} /></p>
      ) : null}

      {groups === null ? (
        <p className="home-screen-loading">
          <Loader2 size={16} className="personal-apps-spin" aria-hidden />
          <Message message={"Loading your apps…"} /></p>
      ) : ordered.length === 0 && !addTile ? (
        // One explanation and one action. The version this replaces stacked
        // two 600px promo cards and a three-step list above the same first
        // action, so an empty Library read as three competing pitches.
        <section className="home-screen-empty" aria-labelledby="home-screen-empty-title">
          <h1 id="home-screen-empty-title"><Message message={"Add your first app"} /></h1>
          <p className="home-screen-empty-text"><Message message={"Add your app and run it privately. Share it only if you choose."} /></p>
          {EmptyLinks ? <EmptyLinks onNavigate={onNavigate} /> : null}
        </section>
      ) : (
        <DndContext
          sensors={sensors}
          collisionDetection={closestCenter}
          onDragEnd={onDragEnd}
        >
          <div ref={gridRef} className="app-grid" data-editing={editing ? "true" : "false"}>
            {/* Presets and Apps share ONE sortable set. A preset used to be
                rendered outside it, which made it the only tile that could
                not be moved and — worse — the only one still launchable while
                everything around it was being dragged. */}
            {/* display: contents except where split view clips the grid to two rows. */}
            <div className="app-grid-apps">
              <SortableContext
                items={ordered.map((tile) => tile.id)}
                strategy={rectSortingStrategy}
              >
                {ordered.map((entry, index) => {
                  const tile =
                    entry.kind === "preset" ? (
                      <PresetTile
                        disambiguator={tileDisambiguators.get(entry.id)}
                        preset={entry.preset}
                        onNavigate={onNavigate}
                        editing={editing}
                        onEditHome={() => setEditing(true)}
                        onRemove={(target) => {
                          setError(null);
                          setRemovingPreset(target);
                        }}
                      />
                    ) : (
                      <AppTile
                        disambiguator={tileDisambiguators.get(entry.id)}
                        group={entry.group}
                        mutable={mutable}
                        menuButton={tileMenuButton}
                        operators={visibleOperatorActivities(
                          activeOperatorsByActorId.get(
                            entry.group.compute_id,
                          ) ?? new Map(),
                          currentPrincipalId,
                        )}
                        editing={editing}
                        onEditHome={() => setEditing(true)}
                        onOpenDetail={onOpenDetail}
                        openApp={openApp}
                        onRemove={(target) => {
                          setError(null);
                          if (removesInOneStep) setRemoving(target);
                          else onOpenDetail(target.instances[0].instance_id);
                        }}
                        onShare={!Share ? undefined : (target) =>
                          setSharing({
                            // The instance being shared is the one the tile
                            // resumes — the same App this tile opens.
                            instanceId: target.instances[0].instance_id,
                            computeId: target.compute_id,
                            name: target.display_name,
                            iconColor: target.icon_color,
                            iconGlyph: target.icon_glyph,
                          })
                        }
                      />
                    );
                  const label =
                    entry.kind === "preset"
                      ? entry.preset.display_name
                      : entry.group.display_name;
                  // Only wrapped while arranging. Outside edit mode the tile is
                  // the same plain element it has always been, so nothing about
                  // tap, ⌘-click or the long-press menu passes through a drag
                  // listener that has no reason to exist yet.
                  return editing ? (
                    <SortableAppTile
                      key={entry.id}
                      id={entry.id}
                      index={index}
                      label={label}
                    >
                      {tile}
                    </SortableAppTile>
                  ) : (
                    <div key={entry.id} className="app-tile-sortable">
                      {tile}
                    </div>
                  );
                })}
              </SortableContext>
            </div>
            {/* Deliberately outside `SortableContext`: "add another" is not an
                App, so it cannot be dragged or dropped onto, and it stays last
                however the Apps above it are arranged. Hidden while arranging
                — the grid is cargo then, and adding is not a rearrangement. */}
            {addTile && !editing ? (
              <AddAppTile sources={addTile.sources} onImport={addTile.onImport} />
            ) : null}
          </div>
        </DndContext>
      )}

      {/* The Spaces' own groups, under the person's own launcher. They carry
          the same Library tile and the same open flow. */}
      {sectionGroups.map((section, index) => (
        <section
          key={section.id}
          className="home-screen-section"
          aria-labelledby={`home-screen-section-${index}`}
        >
          <div className="home-screen-section-heading">
            <h2
              id={`home-screen-section-${index}`}
              className="pane-title home-screen-section-title"
            >
              {section.heading}
            </h2>
            {section.manage ? (
              <button
                type="button"
                className="home-screen-section-manage"
                onClick={section.manage.onClick}
              >{t(section.manage.label)}</button>
            ) : null}
          </div>
          <div className="app-grid">
            {section.groups.map((group) => (
              <SpaceAppTile key={group.compute_id} group={group} />
            ))}
          </div>
        </section>
      ))}

      {sharing && Share ? (
        <Share app={sharing} onClose={() => setSharing(null)} />
      ) : null}

      {removing ? (
        <div className="app-remove-overlay" role="presentation">
          <div className="app-remove-sheet">
            <RemoveAppConfirm
              appName={removing.display_name}
              sets={removeSets}
              busy={removeBusy}
              onCancel={() => {
                setRemoving(null);
                setRemoveSets([]);
              }}
              onRemove={() => {
                setRemoveBusy(true);
                const removedId = removing.compute_id;
                void computeClient
                  .removeApp(removedId)
                  .then(() => {
                    setRemoving(null);
                    setRemoveSets([]);
                    // Off the home screen now, not when a background refresh
                    // next lands: the API has agreed it is gone, so the cached
                    // launcher must agree too before anything is re-read.
                    removeMyAppCompute(removedId);
                    // Only after the API agreed it is gone. `applyLayout`
                    // would ignore the dead id anyway, but leaving it in
                    // storage means a re-added App would silently reclaim its
                    // old position instead of arriving at the end.
                    setLayout((current) => {
                      if (!current) return current;
                      const next = current.filter((id) => id !== removedId);
                      writeLayout(next);
                      return next;
                    });
                    return load();
                  })
                  .catch((cause) => setError(errorMessage(cause)))
                  .finally(() => setRemoveBusy(false));
              }}
            />
          </div>
        </div>
      ) : null}

      {removingPreset ? (
        <div className="app-remove-overlay" role="presentation">
          <div className="app-remove-sheet">
            <RemovePresetConfirm
              appName={removingPreset.display_name}
              onCancel={() => setRemovingPreset(null)}
              onRemove={() => {
                const removedId = removingPreset.id;
                setRemovingPreset(null);
                // No API call and no `load()`: there is no instance to delete
                // and nothing on the server to re-read. The tile is gone
                // because this device says so, and Discover offers it back.
                setDismissedPresets(dismissPreset(removedId));
                // Dropped from the arrangement for the same reason a removed
                // App is: left in place, the id would silently reclaim its old
                // slot when the preset came back, instead of arriving at the
                // end the way anything newly added does.
                setLayout((current) => {
                  if (!current) return current;
                  const next = current.filter((id) => id !== removedId);
                  writeLayout(next);
                  return next;
                });
              }}
            />
          </div>
        </div>
      ) : null}


    </div>
  );
}
