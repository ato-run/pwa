import { useLocale } from "@/i18n/locale";
import { Message } from "@/i18n/Message";
import { lazy, useEffect } from "react";
import {
  detailsNavigationTarget,
  legacyInstanceDetailTarget,
} from "@/app/routing/appDetailsUrl";
import type { DiscoveryUrlState } from "@/app/routing/appTargets";
// Account-mode pages (cookie session only). Never gated on a Desktop Runtime;
// never call /v1/runtime/*.
//
// These are the core routes: Library, Runners and Settings. A distribution's
// routes come from the installed extension set and are asked first.
import { initiateSignIn } from "../../auth/accountCallback";
import {
  isSettingsSectionOffered,
  resolveSettingsSection,
} from "../../components/settingsSections";
import { hasCachedMyApps } from "@/components/personal-apps/myAppsStore";
import {
  homeViewTarget,
  type HomeView,
} from "@/components/personal-apps/homeView";
import { parsePersonalAppsRoute } from "../routing/routeParser";
import type { NavigateOptions } from "../routing/useAppNavigation";
import type { AccountController } from "../account/useAccountController";
import { RunnersApiClient } from "../../api/runnersClient";
import { useExtensions } from "../extensions/registry";
import "./accountRoutes.css";

// Connected Runner registry client (/v1/runners), cookie-authenticated.
const runnersClient = new RunnersApiClient();

const SettingsIndex = lazy(() => import("../../components/SettingsIndex"));
const SettingsSectionPage = lazy(
  () => import("../../components/SettingsSectionPage"),
);
const RunnersList = lazy(() => import("../../components/RunnersList"));
const LibraryHome = lazy(
  () => import("@/components/personal-apps/LibraryPane"),
);

function LegacyAppDetailRedirect({
  target,
  navigate,
}: {
  target: string;
  navigate: (route: string, opts?: NavigateOptions) => void;
}) {
  useEffect(() => {
    navigate(target, { replace: true });
  }, [target, navigate]);
  // The redirect is immediate; this is the neutral blank already used while a
  // home view resolves, not a second "not found" state.
  return <div className="landing-resolve" aria-hidden="true" />;
}

export default function AccountRoutes({
  route,
  navigate,
  addSource = null,
  homeView = "split",
  discoveryState = null,
  account,
}: {
  route: string;
  navigate: (route: string, opts?: NavigateOptions) => void;
  addSource?: string | null;
  /**
   * The Home split-view arrangement from the URL (`?view=…`). Optional so
   * older call sites keep rendering the default split; App.tsx always passes
   * the live value from `useAppNavigation`.
   */
  homeView?: HomeView;
  discoveryState?: DiscoveryUrlState | null;
  account: AccountController;
}) {
  useLocale();
  const {
    accountState,
    setAccountState,
    commitSignedInSession,
    refreshAccountState,
    handleAccountSignIn,
    handleAccountSignOut,
  } = account;
  const extensionSet = useExtensions();
  for (const extensionRoute of extensionSet.routes) {
    const screen = extensionRoute({
      route,
      navigate,
      addSource,
      homeView,
      discoveryState,
      account,
    });
    if (screen !== undefined) return <>{screen}</>;
  }
  const Home = extensionSet.library.Home ?? LibraryHome;
  // Personal Apps. `/` IS My Apps: an App whose whole promise is "it is
  // there when you come back" cannot live one click down.
  //
  // These pages do NOT run through any PWA session/console controller: an
  // App's lifetime is owned by its Instance URL, not by PWA navigation. Closing
  // an embedded view releases the view only; nothing about the App stops.
  const personalAppsRoute = parsePersonalAppsRoute(route);
  if (personalAppsRoute) {
    if (personalAppsRoute.kind === "list") {
      // Blank only while there is genuinely nothing to show. With a cached
      // launcher snapshot, `/` paints it and the session check resolves
      // behind it — My Apps is a home screen, and a home screen that waits
      // on a round trip before drawing anything is the defect this avoids.
      // `authState` below carries the distinction, so nothing here claims
      // the person is signed in before the check answers.
      if (accountState.status === "loading" && !hasCachedMyApps()) {
        return <div className="landing-resolve" aria-hidden="true" />;
      }
      // A signed-out visitor never reaches this screen: App.tsx renders the
      // distribution's signed-out home outside the product shell. The remaining states
      // here are the ones that belong to a person with (or about to show)
      // their own Library.
      // A session check that FAILED is not a signed-out person: offline, or
      // an API that blinked. With a cached launcher there is something
      // honest to show, so show it (read-only — `authState` stays
      // unconfirmed) instead of replacing everybody's apps with an error.
      if (accountState.status === "error" && !hasCachedMyApps()) {
        return (
          <div className="home-screen">
            <div className="wizard-alert wizard-alert--danger" role="alert">
              <Message message={"Couldn’t check whether you’re signed in."} />
            </div>
            <button
              type="button"
              className="wizard-btn"
              onClick={() => void refreshAccountState()}
            >
              <Message message={"Try again"} />
            </button>
          </div>
        );
      }
      return (
        <Home
          view={homeView}
          signedIn={accountState.status === "signed_in"}
          // `error` is deliberately NOT `signed_out`: signing out erases the
          // cached launcher, and a failed session check must never do that.
          // (An actual `signed_out` never reaches this screen, so only
          // verified / still-checking reach this screen.)
          authState={
            accountState.status === "signed_in" ? "verified" : "pending"
          }
          userId={
            accountState.status === "signed_in"
              ? accountState.session.user.id
              : ""
          }
          onSignIn={handleAccountSignIn}
          onNavigate={navigate}
          onAdd={() => navigate(extensionSet.library.addRoute)}
          onOpenDetail={(instanceId) =>
            navigate(
              detailsNavigationTarget(
                { kind: "instance", id: instanceId },
                "overview",
                window.location.pathname + window.location.search,
              ),
            )
          }
          // `replace`: flipping panes is a view toggle, not a place — it
          // must not stack a history entry per click, while the URL still
          // reflects the view so reloads restore it.
          onViewChange={(view) =>
            navigate(homeViewTarget(view), { replace: true })
          }
        />
      );
    }
    if (personalAppsRoute.kind === "detail") {
      // /apps/<id> used to be a page. The product now shows the app as a
      // detail modal on the home surface; redirecting keeps old links, shared
      // URLs and bookmarks working instead of falling through to "Page not
      // found".
      return (
        <LegacyAppDetailRedirect
          target={legacyInstanceDetailTarget(personalAppsRoute.instanceId)}
          navigate={navigate}
        />
      );
    }
  }
  if (route === "/runners") {
    return (
      <RunnersList
        client={runnersClient}
        accountState={accountState}
        onAccountSignIn={handleAccountSignIn}
      />
    );
  }
  if (route === "/settings") {
    return (
      <SettingsIndex
        accountState={accountState}
        onAccountSignIn={initiateSignIn}
        onAccountSignOut={handleAccountSignOut}
        onAccountSignedIn={commitSignedInSession}
        onOpenSection={(section) => navigate(`/settings/${section}`)}
      />
    );
  }
  if (route.startsWith("/settings/")) {
    // `resolveSettingsSection` also follows legacy aliases (`/settings/account`
    // → Sign-in & security), so an old bookmark still lands on the page that
    // now owns that content instead of falling through to "Unknown route".
    const section = resolveSettingsSection(route.slice("/settings/".length));
    if (
      section &&
      isSettingsSectionOffered(section, extensionSet.settings.sections) &&
      (extensionSet.settings.sectionOffered?.(section, { accountState }) ?? true)
    ) {
      return (
        <SettingsSectionPage
          key={section}
          section={section}
          navigate={navigate}
          accountState={accountState}
          loadCloudUsage={extensionSet.settings.loadCloudUsage}
          onAccountChanged={() => void refreshAccountState()}
          onSignOut={handleAccountSignOut}
          onDeleted={() => {
            setAccountState({ status: "signed_out" });
            navigate("/settings");
          }}
          onBack={() => navigate("/settings")}
        />
      );
    }
  }
  // A genuinely unrecognized route — an honest fallback rather than silently
  // rendering another screen, which would hide a broken/typo'd deep link
  // behind working-looking content.
  return (
    <div className="empty-state">
      <h1>
        <Message message="Page not found" />
      </h1>
      <p>
        <Message message="This page may have moved or been removed." />
      </p>
      <button type="button" className="btn" onClick={() => navigate("/")}>
        <Message message={extensionSet.labels.notFoundAction} />
      </button>
    </div>
  );
}
