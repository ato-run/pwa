import {
  lazy,
  Suspense,
  useEffect,
  useRef,
  useState,
  type ComponentType,
  type ReactNode,
} from "react";
import { Download } from "lucide-react";
import App from "@/App";
import type { AccountController } from "@/app/account/useAccountController";
import { atoBranding, type Branding } from "@/app/branding";
import type { AccountSession } from "@/auth/accountTypes";
import { coreExtensions } from "@/app/extensions/core";
import { installExtensions } from "@/app/extensions/registry";
import type { AppExtensionSet, Navigate } from "@/app/extensions/types";
import { consumeAccountNext, sanitizeAccountNext } from "@/auth/accountCallback";
import { hasCapability } from "@/app/connection";
import LoadingView from "@/components/LoadingView";
import { t } from "@/i18n/locale";
import { applyBranding, brandingSiteName } from "./branding";
import ConnectedMcpApps from "@/components/ConnectedMcpApps";
import InstanceAccessConsent from "@/components/InstanceAccessConsent";
import InstanceOperationConsent from "@/components/InstanceOperationConsent";
import ManagementOAuthConsent from "@/components/ManagementOAuthConsent";
import PortableImportPage from "./PortableImportPage";
import OpenAppPage from "./OpenAppPage";
import PairPage from "./PairPage";
import PasskeySettings from "./PasskeySettings";
import SetupPage from "./SetupPage";
import SignIn from "./SignIn";
import AdminAccountsPage from "./AdminAccountsPage";
import RunnerDetailPage from "./RunnerDetailPage";
import RunnersSettingsPage from "./RunnersSettingsPage";
import TeamSettingsPage from "./TeamSettingsPage";
import TeamsSettings from "./TeamsSettings";
import { teamSettingsPath } from "./teamClient";
import SelfhostWorkspace from "./workspace/SelfhostWorkspace";
import { openAppFromLibrary } from "./workspace/store";

const reload = () => window.location.reload();

/**
 * An administrator's old `/runners` bookmark. Runner management moved into the
 * administrator's settings, so the retired address leads there instead of
 * rendering a second copy of the list.
 */
function RunnersMoved({ navigate }: { navigate: Navigate }) {
  useEffect(() => {
    navigate("/settings/runners", { replace: true });
  }, [navigate]);
  return <div className="landing-resolve" aria-hidden="true" />;
}

/**
 * Somebody who is not a host administrator. Their account may own nothing on
 * this installation's Runners, and the list is not theirs to manage: say where
 * it lives instead of showing a management screen the API would refuse.
 */
function RunnersAdminOnly({ navigate }: { navigate: Navigate }) {
  return (
    <div className="home-screen">
      <p className="settings-action-desc">
        {t("Runners are managed by an administrator on this installation.")}
      </p>
      <button
        type="button"
        className="settings-link"
        onClick={() => navigate("/")}
      >
        {t("Library")}
      </button>
    </div>
  );
}

// The Library is the core's largest screen; load it with the route that draws
// it, as the hosted set's own Library home is loaded.
const SelfhostLibraryHome = lazy(() => import("./LibraryHome"));
// The hosted App-permissions screen: one permission per App, shared by every
// AI connected to this account. Also loaded with its route.
const McpPermissionsPage = lazy(
  () => import("@/components/McpPermissionsPage"),
);

export type AccountPage = {
  path: string;
  label: string;
  component: ComponentType<{ session: AccountSession; onNavigate?: (route: string) => void }>;
  /** Reached by a link or a redirect, not from the header. */
  nav?: false;
};

// The self-hosted pages beside the core's Library (`/`), Runners (`/runners`)
// and Settings (`/settings`). Each is drawn inside the same shell.
export const basePages: AccountPage[] = [
  // Reached from the Library's "Add app" button, not from the header.
  { path: "/apps/import", label: "Import", component: PortableImportPage, nav: false },
  // An app host redirects a browser without an app session here.
  { path: "/apps/open", label: "Open", component: OpenAppPage, nav: false },
];

/** What every signed-in screen does while the session is unresolved. */
function sessionRequired(
  account: AccountController,
  render: (session: AccountSession) => ReactNode,
): ReactNode {
  const state = account.accountState;
  if (state.status === "loading") return <LoadingView />;
  if (state.status !== "signed_in") {
    return (
      <div className="home-screen">
        <div className="wizard-alert wizard-alert--danger" role="alert">{t("Could not load your session. Try signing in again.")}</div>
        <button type="button" className="wizard-btn" onClick={() => void account.refreshAccountState()}>{t("Try again")}</button>
      </div>
    );
  }
  return render(state.session);
}

/**
 * The core's `/sign-in` route, which the hosted set registers itself and the
 * self-hosted set has to supply: signed out it is the installation's sign-in
 * screen; signed in it is a redirect to the destination saved before signing
 * in (never a 404); while the session is still resolving it is the core's
 * loading view, so no not-found screen flashes first.
 */
/**
 * Where the installation sends a visitor it needs signed in: the OpenID
 * Provider's authorize endpoint (`/sign-in?next=/v1/selfhost/oidc/authorize…`)
 * when an app asks Ato to sign someone in. The target is sanitized to a
 * same-origin path, exactly like a saved destination.
 */
function rememberNextFromQuery() {
  const next = new URLSearchParams(window.location.search).get("next");
  if (!next) return;
  try {
    sessionStorage.setItem("ato_account_next", sanitizeAccountNext(next));
  } catch {
    // Without storage the visitor lands on the Library after signing in.
  }
}

/**
 * The retired standalone team page (/teams/:id) now lives inside Settings ->
 * Teams. Old links, bookmarks and shared URLs are replaced by the new location,
 * so the address bar catches up instead of a page that no longer exists.
 */
function TeamSettingsRedirect({ teamId, navigate }: { teamId: string; navigate: Navigate }) {
  const target = teamSettingsPath(teamId);
  useEffect(() => {
    navigate(target, { replace: true });
  }, [navigate, target]);
  // The redirect is immediate; this is the same neutral blank the core uses
  // while a legacy link resolves, not a second "not found" state.
  return <div className="landing-resolve" aria-hidden="true" />;
}

/** A destination served by the API (the OpenID Provider) is a page load, not a route. */
function goTo(target: string, navigate: Navigate) {
  if (target.startsWith("/v1/")) window.location.replace(target);
  else navigate(target, { replace: true });
}

function SelfhostSignIn({ navigate, account }: { navigate: Navigate; account: AccountController }) {
  const state = account.accountState;
  const consumed = useRef(false);
  const remembered = useRef(false);
  if (!remembered.current) {
    remembered.current = true;
    rememberNextFromQuery();
  }
  useEffect(() => {
    // Once only: the target is consumed from storage, and StrictMode's double
    // effect would otherwise follow the empty second read to the fallback.
    if (state.status !== "signed_in" || consumed.current) return;
    consumed.current = true;
    goTo(consumeAccountNext("/"), navigate);
  }, [navigate, state.status]);
  if (state.status === "loading" || state.status === "signed_in") return <LoadingView />;
  // A failed session check is a visitor who can still sign in.
  return (
    <div className="gallery-standalone">
      <SignIn onSignedIn={() => window.location.assign(consumeAccountNext("/"))} />
    </div>
  );
}

/**
 * The self-hosted additions to the core: its pages, their header entries, the
 * sign-in routes every visit passes through, and the passkey screen.
 */
export function selfhostExtensions(pages: readonly AccountPage[], branding: Branding = atoBranding): AppExtensionSet {
  const siteName = brandingSiteName(branding);
  return {
    // The organization's own look, read from the host at runtime.
    branding,
    // The installation serves the management MCP route itself, on the origin
    // that serves this web app. The deployment name is the same name its
    // header and tab title show; the late-branding re-install updates both.
    ai: {
      mcpUrl: `${window.location.origin}/v1/mcp`,
      deploymentName: siteName,
    },
    routes: [
      // Runner management is the host administrator's, and lives in their
      // settings. The core's /runners screen is never drawn for this
      // distribution: an administrator's old bookmark is moved to the settings
      // section, and everybody else is told who manages it.
      ({ route, navigate, account }) => {
        const state = account.accountState;
        if (route === "/runners") {
          if (state.status !== "signed_in") {
            return sessionRequired(account, () => null);
          }
          return state.session.user.is_admin === true ? (
            <RunnersMoved navigate={navigate} />
          ) : (
            <RunnersAdminOnly navigate={navigate} />
          );
        }
        if (
          route === "/settings/runners" ||
          route.startsWith("/settings/runners/")
        ) {
          if (
            state.status !== "signed_in" ||
            state.session.user.is_admin !== true
          ) {
            // Let the core fall through: a non-administrator's settings page
            // for this section is not offered, so this is an honest not-found.
            return undefined;
          }
          if (route === "/settings/runners") {
            return <RunnersSettingsPage navigate={navigate} />;
          }
          const raw = route.slice("/settings/runners/".length);
          let runnerId: string;
          try {
            runnerId = decodeURIComponent(raw);
          } catch {
            return undefined;
          }
          if (!runnerId || runnerId.includes("/")) return undefined;
          return (
            <RunnerDetailPage
              key={runnerId}
              runnerId={runnerId}
              navigate={navigate}
            />
          );
        }
        return undefined;
      },
      // A team is managed in Settings -> Teams: the list is the section and one
      // team is its sub-path, so the screen is drawn inside the same settings
      // layout with the list as its way back. Not a header entry: it is reached
      // from that team's section heading in the Library and from Settings.
      ({ route, navigate, account }) => {
        const match = /^\/settings\/teams\/([^/]+)\/?$/.exec(route);
        if (!match) return undefined;
        const teamId = decodeURIComponent(match[1]);
        return sessionRequired(account, (session) => (
          <TeamSettingsPage
            key={session.user.id + ":" + teamId}
            teamId={teamId}
            session={session}
            onNavigate={navigate}
          />
        ));
      },
      // The standalone page is gone; a link to it redirects into Settings.
      ({ route, navigate }) => {
        const match = /^\/teams\/([^/]+)\/?$/.exec(route);
        if (!match) return undefined;
        return (
          <TeamSettingsRedirect
            teamId={decodeURIComponent(match[1])}
            navigate={navigate}
          />
        );
      },
      // The hosted App-permissions screen. A distribution's route is asked
      // before the core's settings section, so /settings/permissions is this
      // screen (the same one hosted draws) while every other section keeps the
      // core settings layout.
      ({ route, navigate, account }) => {
        if (
          route !== "/settings/permissions" &&
          !/^\/settings\/permissions\/[^/]+$/.test(route)
        )
          return undefined;
        const raw = route.slice("/settings/permissions/".length);
        let instanceId: string | undefined;
        if (raw) {
          try {
            instanceId = decodeURIComponent(raw);
          } catch {
            return undefined;
          }
          if (!instanceId || instanceId.includes("/")) return undefined;
        }
        return sessionRequired(account, () => (
          <Suspense fallback={<LoadingView />}>
            <McpPermissionsPage
              key={route}
              instanceId={instanceId}
              navigate={navigate}
            />
          </Suspense>
        ));
      },
      ({ route, navigate, account }) => {
        const page = pages.find(({ path }) => path === route);
        if (!page) return undefined;
        return sessionRequired(account, (session) => (
          <page.component key={session.user.id} session={session} onNavigate={navigate} />
        ));
      },
    ],
    // Decided before the signed-out home and before the shell, so a pairing
    // link, a setup code link and the sign-in screen are reachable in every
    // session state.
    standaloneRoutes: [
      // The management-OAuth consent the hosted authorization server redirects
      // to (/oauth/authorize?request_id=...), and the app-level consent screens
      // beside it. They render in every session state: a signed-out visitor
      // gets the screen's own sign-in redirect, which saves this URL as the
      // next target, and the existing sign-in handling returns them here.
      {
        match: (route) => route === "/oauth/authorize",
        render: ({ navigate }) => (
          <ManagementOAuthConsent navigate={navigate} />
        ),
      },
      {
        match: (route) => route === "/instance-consent",
        render: ({ navigate }) => <InstanceAccessConsent navigate={navigate} />,
      },
      {
        match: (route) => route === "/oauth/instance",
        render: ({ navigate }) => (
          <InstanceOperationConsent navigate={navigate} />
        ),
      },
      // A pairing link signs in on its own: gating it behind the session
      // would make the very link that establishes the session unusable.
      {
        match: (route) => route === "/pair",
        render: () => (
          <div className="gallery-standalone">
            <PairPage />
          </div>
        ),
      },
      // The administrator hands an account over with a one-time code; the
      // page sets the password that makes the account usable afterwards.
      {
        match: (route) => route === "/setup",
        render: () => (
          <div className="gallery-standalone">
            <SetupPage />
          </div>
        ),
      },
      {
        match: (route) => route === "/sign-in",
        render: ({ navigate, account }) => <SelfhostSignIn navigate={navigate} account={account} />,
      },
    ],
    // Nothing here is public: a signed-out visit to any other route is the
    // sign-in screen, and the page is reloaded so every cache starts from the
    // new session.
    signedOutHome: () => (
      <div className="gallery-standalone">
        <SignIn onSignedIn={reload} />
      </div>
    ),
    // Every screen's tab reads as the installation: the same name the sign-in
    // screen shows (the organization's page title or name, else Ato).
    routeTitle: () => siteName,
    labels: { siteName },
    header: {
      navItems: pages.filter(page => page.nav !== false).map(page => ({
        id: page.path,
        label: page.label,
        route: page.path,
        icon: <Download size={18} aria-hidden="true" />,
      })),
      // The Library is the home screen and has its own "Add app" button, so
      // the header carries no Library or Import entry.
      showLibrary: false,
      // Runners are the host administrator's settings, not a place in a
      // person's account menu; the administrator reaches them from Settings.
      showRunners: false,
    },
    // The signed-in main column is a workspace: a rail of tabs beside the
    // route's own screen. The hosted set installs no workspace, so ato.run
    // keeps the shell it has.
    shell: {
      Workspace: SelfhostWorkspace,
    },
    library: {
      // The host owns the arrangement; there is no hosted ordering surface to
      // explain, so the grid carries no order label.
      orderLabel: false,
      // A Library app opens as a tab in the workspace, not a new browser tab.
      // The tab itself keeps the explicit browser open.
      openApp: openAppFromLibrary,
      // The host shares team Spaces into the Library; they are drawn under
      // the person's own apps as sections of the same pane.
      Home: SelfhostLibraryHome,
    },
    settings: {
      // Teams is the installation's own, and the one place a team is managed:
      // its list is this section and a team is its sub-path. A person with no
      // team to manage still has the section (it says so), because that is
      // where a manager finds the team they were just made owner of. Accounts
      // and execution environments are the host administrator's, and only an
      // active administrator sees them.
      // App permissions and the connected AI are the person's own, and every
      // installation serves them now that it has the same OAuth surface.
      sections: ["permissions", "connections", "teams", "admin", "runners"],
      sectionOffered: (section, { accountState }) => {
        if (section === "teams") return accountState.status === "signed_in";
        if (section === "admin" || section === "runners") {
          return (
            accountState.status === "signed_in" &&
            accountState.session.user.is_admin === true
          );
        }
        return undefined;
      },
      // Sign-in & security is a core section; what it shows for passkeys is
      // the distribution's own API.
      renderSection: ({ section, accountState, navigate }) => {
        if (section === "security" && hasCapability("account_passkeys")) {
          return <PasskeySettings />;
        }
        if (section === "connections" && accountState.status === "signed_in") {
          // The hosted "Connected AI" surface: the OAuth connections that may
          // use this account, each with its connection permissions and a
          // disconnect. Its hosted siblings (GitHub external services, billing)
          // are not served by this installation, so only this one is drawn.
          return <ConnectedMcpApps navigate={navigate} />;
        }
        if (section === "teams" && accountState.status === "signed_in") {
          return <TeamsSettings navigate={navigate} />;
        }
        if (
          section === "admin" &&
          accountState.status === "signed_in" &&
          accountState.session.user.is_admin === true
        ) {
          return (
            <AdminAccountsPage
              session={accountState.session}
              navigate={navigate}
            />
          );
        }
        return undefined;
      },
    },
  };
}

/** A distribution can append pages and links through the same page table. */
export function SelfhostApp({ extraPages = [], branding = atoBranding, refreshBranding }: {
  extraPages?: readonly AccountPage[];
  branding?: Branding;
  /**
   * A second, slower read of the host's branding, offered when the first one
   * fell back to Ato. Installing what it returns into the live extension set
   * is what makes the header, the tab title and the accent catch up on every
   * route — including a /settings opened directly, before the host answered.
   */
  refreshBranding?: () => Promise<Branding>;
}) {
  // Installed once, before the first screen reads it.
  useState(() => installExtensions(coreExtensions, selfhostExtensions([...basePages, ...extraPages], branding)));
  // The page table is the distribution's, fixed for the document's life.
  const pages = useRef([...basePages, ...extraPages]);
  useEffect(() => {
    // The first read already carries the brand: there is nothing to settle.
    if (!refreshBranding || branding.custom) return;
    let active = true;
    void refreshBranding().then((late) => {
      if (!active || !late.custom) return;
      applyBranding(late);
      installExtensions(coreExtensions, selfhostExtensions(pages.current, late));
    });
    return () => {
      active = false;
    };
  }, [branding, refreshBranding]);
  return <App />;
}
