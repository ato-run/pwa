// The extension boundary between the open-source application and a
// distribution's additions.
//
// The core (`coreExtensions`) is the whole self-hosted product: Shell, Library,
// launch/operate/save, Runners, Account and settings. A distribution adds
// pages and navigation by registering them here; it never patches a core
// component. The hosted entry installs core + platform, the self-hosted entry
// installs the core alone, and nothing under `src/app`, `src/components` that
// the core reaches may import a platform module.
//
// Registering a page is presentation only. Whether a caller may use an API is
// decided by the server; a hidden control is not an authorization check.
import type { ComponentType, ReactNode } from "react";
import type { CloudUsage } from "@/api/runs";
import type { Branding } from "@/app/branding";
import type { AccountAuthState, AccountUser } from "@/auth/accountTypes";
import type { AccountController } from "@/app/account/useAccountController";
import type { AppNavigation, NavigateOptions } from "@/app/routing/useAppNavigation";
import type {
  AppDetailsState,
  AppDetailsTab,
  DiscoveryUrlState,
} from "@/app/routing/appTargets";
import type { HomeView } from "@/components/personal-apps/homeView";
import type { MyAppsAuthState } from "@/components/personal-apps/myAppsStore";
import type { PresetAppDefinition } from "@/components/personal-apps/presetApps";
import type { AppSourcePresentation } from "@/components/personal-apps/types";
import type { SettingsSection as SettingsSectionId } from "@/components/settingsSections";

export type Navigate = (route: string, opts?: NavigateOptions) => void;

/** What an in-shell route is given. */
export type ShellRouteContext = {
  route: string;
  navigate: Navigate;
  addSource: string | null;
  homeView: HomeView;
  discoveryState: DiscoveryUrlState | null;
  account: AccountController;
};

/**
 * One in-shell route. Returns `undefined` when the route is not its own, so
 * the next registration (and finally the core) is asked.
 */
export type ShellRoute = (context: ShellRouteContext) => ReactNode | undefined;

/** A full-screen route rendered outside the shell (callbacks, consent). */
export type StandaloneRoute = {
  match: (route: string) => boolean;
  render: (context: {
    route: string;
    navigate: Navigate;
    account: AccountController;
  }) => ReactNode;
};

/** What the shell knows when it draws its chrome. */
export type ShellContext = {
  route: string;
  discoveryState: DiscoveryUrlState | null;
  homeView: HomeView;
  onNavigate: Navigate;
  user: AccountUser | null;
};

/** What the workspace wrapper around the main column is given. */
export type ShellWorkspaceProps = {
  route: string;
  onNavigate: Navigate;
  /** The signed-in person, or null while the session is still resolving. */
  user: AccountUser | null;
  /** The route's own screen; a workspace shows it inside the matching tab. */
  children: ReactNode;
};

export type ShellHeaderHostProps = {
  onNavigate: Navigate;
  user?: AccountUser | null;
  onSignIn?: () => void;
  onSignOut?: () => void;
  activeSection?: string | null;
  scrollHeaderScreen?: "discover" | "library" | null;
  variant?: "default" | "hub";
};

/** A primary navigation entry drawn after Library. */
export type HeaderNavEntry = {
  id: string;
  /** English source string; translated where it is drawn. */
  label: string;
  route: string;
  icon?: ReactNode;
};

export type HeaderSlotProps = {
  onNavigate: Navigate;
  user: AccountUser | null;
  activeSection: string | null;
};

export type AccountMenuSlotProps = {
  onNavigate: Navigate;
  /** Close the account menu (before navigating away). */
  close: () => void;
};

export type LibraryHomeProps = {
  view: HomeView;
  signedIn: boolean;
  authState?: MyAppsAuthState;
  userId?: string;
  onSignIn: () => void;
  onNavigate: (route: string) => void;
  onAdd: () => void;
  onOpenDetail: (instanceId: string) => void;
  onViewChange: (view: HomeView) => void;
};

export type ShareTargetProps = {
  app: {
    instanceId: string;
    computeId: string;
    name: string;
    iconColor: string | null;
    iconGlyph: string | null;
  };
  onClose: () => void;
};

export type InstanceDetailsProps = {
  userId: string;
  instanceId: string;
  activeTab: Exclude<AppDetailsTab, "reviews">;
  onSelectTab: (tab: AppDetailsTab) => void;
  onBack: () => void;
  onDeleted: () => void;
  onOpenSibling: (instanceId: string) => void;
  onNavigate: Navigate;
};

export type PublicDetailsProps = {
  state: AppDetailsState;
  navigation: AppNavigation;
  accountState: AccountAuthState;
  onSignIn: () => void;
};

export type SettingsSectionContext = {
  section: SettingsSectionId;
  accountState: AccountAuthState;
  navigate?: (path: string) => void;
  /** Monthly managed-compute usage, when the route supplies a loader. */
  loadCloudUsage?: () => Promise<CloudUsage | null>;
};

/**
 * How a person connects their own AI to this deployment: the MCP endpoint the
 * AI connects to, and the deployment's own name to put in the prompt. Absent
 * means this deployment offers no AI connection; the entries then explain that
 * instead of copying anything.
 */
export type AiConnection = {
  /** Absolute management MCP URL (the deployment's API origin plus `/v1/mcp`). */
  mcpUrl: string;
  /** What this deployment calls itself, e.g. `ato.run` or the installation's name. */
  deploymentName: string;
};

export type AppExtensions = {
  /** The operating organization's branding, with the Ato default. */
  branding: Branding;

  /**
   * Where an external AI connects for this deployment. A deployment resolves
   * it from its own configuration (the hosted API origin, the installation's
   * own origin); shared code never names an origin of its own.
   */
  ai?: AiConnection;

  /** Run once by the entry, before the first render. */
  boot: ReadonlyArray<() => void>;

  /** Tried in order, before the core routes. */
  routes: ReadonlyArray<ShellRoute>;
  standaloneRoutes: ReadonlyArray<StandaloneRoute>;

  /**
   * What a signed-out visitor sees instead of the shell. `undefined` keeps the
   * shell (each core screen then shows its own signed-out state).
   */
  signedOutHome?: (context: {
    route: string;
    navigation: AppNavigation;
    account: AccountController;
  }) => ReactNode | undefined;

  /** Mounted once beside the shell (deep-link dialogs and the like). */
  overlays: ReadonlyArray<ComponentType>;

  /** Document title for a route; `undefined` falls through to the core. */
  routeTitle?: (route: string, homeView: HomeView) => string | null | undefined;

  /** URL-owned state the core router does not define itself. */
  url: {
    /** The browse/preview state of `/`; the core has none. */
    discoveryState?: (pathname: string, search: string) => DiscoveryUrlState | null;
    /** Rewrite a retired URL form to its current one. */
    migrateLegacy?: (pathname: string, search: string) => string | null;
  };

  /** Told every account-state transition, before the screens re-render. */
  onAccountChange: ReadonlyArray<(state: AccountAuthState) => void>;

  shell: {
    /** Wraps the whole shell (providers the header and the screens share). */
    Frame?: ComponentType<ShellContext & { children: ReactNode }>;
    /**
     * Draws the signed-in main column as a workspace: a rail of tabs beside the
     * route's own screen. Absent (the hosted set) leaves the shell exactly as
     * it was.
     */
    Workspace?: ComponentType<ShellWorkspaceProps>;
    /** Replaces the core header. It composes the same core header pieces. */
    Header?: ComponentType<ShellHeaderHostProps>;
    /** Which header entry is current, and whether the header hides on scroll. */
    headerState?: (context: ShellContext) => {
      activeSection: string | null;
      scrollHeaderScreen: "discover" | "library" | null;
    };
    /** Shell-level overlays (command palette, launcher). */
    Overlays?: ComponentType<ShellContext>;
    Footer?: ComponentType;
  };

  header: {
    /** Primary navigation entries after Library. */
    navItems: ReadonlyArray<HeaderNavEntry>;
    /**
     * Whether the core header draws its Library entry. An installation whose
     * Library is already the home screen, with its own "Add app" control, sets
     * false; with no other entries the header then draws no primary navigation
     * at all. The default (undefined = true) keeps the entry.
     */
    showLibrary?: boolean;
    /**
     * Whether the shared account menu offers its core "Runners" row. An
     * installation whose Runners are managed in its administrator settings
     * sets false; the default (undefined = true) keeps the hosted menu as it
     * is.
     */
    showRunners?: boolean;
    /** Controls left of the account control. */
    actions: ReadonlyArray<ComponentType<HeaderSlotProps>>;
    /** Rows under the identity, above Settings. */
    accountMenuItems: ReadonlyArray<ComponentType<AccountMenuSlotProps>>;
  };

  library: {
    /** Replaces the Library home; it composes the same core Library pane. */
    Home?: ComponentType<LibraryHomeProps>;
    /**
     * Claims a Library app opening. A distribution that runs a workspace opens
     * the app as a tab here instead of a new browser tab. Modifier-click,
     * middle-click and the tile's own form are left to the browser, so a
     * person can still get a real browser tab. Absent means the Library's
     * existing open is unchanged.
     */
    openApp?: (instanceId: string) => void;
    /** Where "Add App" goes. */
    addRoute: string;
    /** Built-in tiles that are not owned instances. */
    presets?: () => PresetAppDefinition[];
    /**
     * The note under a preset's removal question, e.g. where the tile can be
     * found again. The distribution that installs presets supplies it, because
     * only it knows where that is; absent means the question stands alone.
     */
    presetRemovalNote?: string;
    /** Where a preset tile's "App info" goes. */
    presetRoute?: (presetId: string) => string;
    /** Draw the grid's order label ("Default order", "Custom order", …).
     *  Defaults to true; an installation that does not present the grid's
     *  order as a setting can turn it off. */
    orderLabel?: boolean;
    /** Links beside the grid's order label. */
    InfoLinks?: ComponentType;
    /** Links under the empty Library's first action. */
    EmptyLinks?: ComponentType<{ onNavigate?: (route: string) => void }>;
    /** The help mark beside the Library title. */
    Help?: ComponentType<{ onClose: () => void }>;
    /** Sharing an owned app; absent means the tile offers no Share row. */
    Share?: ComponentType<ShareTargetProps>;
  };

  details: {
    /** Replaces the core instance settings sheet. */
    Instance?: ComponentType<InstanceDetailsProps>;
    /** Details of something that is not an owned instance (a public listing). */
    Public?: ComponentType<PublicDetailsProps>;
    /**
     * Reads the PUBLIC source of a listing this installation did not create
     * (an App added from the hosted catalogue). Only a distribution with a
     * public catalogue can answer; the core default is absent, and the details
     * screen then offers no public-source branch.
     */
    PublicSource?: (discoverAppId: string) => Promise<AppSourcePresentation>;
  };

  settings: {
    /** Sections offered in addition to the core's, in display order. */
    sections: ReadonlyArray<SettingsSectionId>;
    /**
     * Whether a section applies to this viewer at all. `false` hides its row
     * and its page (a host administrator's area is only for administrators);
     * `undefined` leaves the registered section offered as before. This is
     * presentation: the server refuses every request regardless.
     */
    sectionOffered?: (
      section: SettingsSectionId,
      context: { accountState: AccountAuthState },
    ) => boolean | undefined;
    /** Renders a registered section; `undefined` when it is not its own. */
    renderSection?: (context: SettingsSectionContext) => ReactNode | undefined;
    /** Monthly managed-compute usage for the section that shows it. */
    loadCloudUsage?: () => Promise<CloudUsage | null>;
    /** Summary shown on a registered section's index row. */
    useSectionSummaries?: (signedIn: boolean) => Partial<Record<SettingsSectionId, string>>;
  };

  /** English source labels a distribution rewords. */
  labels: {
    /** The not-found screen's way home. */
    notFoundAction: string;
    /** Suffix of the document title. */
    siteName: string;
  };
};

type Grouped = "branding" | "url" | "shell" | "header" | "library" | "details" | "settings" | "labels";

/** A partial set, merged over the ones installed before it. */
export type AppExtensionSet = Partial<Omit<AppExtensions, Grouped>> & {
  [Key in Grouped]?: Partial<AppExtensions[Key]>;
};
