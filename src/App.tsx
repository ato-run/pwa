// Application root: composes the two state lanes (navigation, account) and
// picks the shell for the current route. The lanes themselves live under
// src/app/:
//   routing/  — URL parsing + route state + navigate (useAppNavigation)
//   account/  — cookie session (useAccountController)
//   routes/   — the core route → screen switches
//   extensions/ — what a distribution adds (routes, header, home, overlays)
import { lazy, useEffect } from "react";
import { useLocale } from "./i18n/locale";
import AccountShell from "./components/AccountShell";
import DeferredView from "./components/DeferredView";
import LoadingView from "./components/LoadingView";
import AuthRecoveryDialog from "./components/AuthRecoveryDialog";
import ErrorBanner from "./components/ErrorBanner";
import { useAppNavigation } from "./app/routing/useAppNavigation";
import {
  isPersonalAppsSurface,
  isMainBleedRoute,
  usesOwnHeader,
} from "./app/routing/routeChrome";
import { useAccountController } from "./app/account/useAccountController";
import AccountRoutes from "./app/routes/AccountRoutes";
import { documentTitle } from "./app/routing/documentTitle";
import { useExtensions } from "./app/extensions/registry";

const AppDetailsModal = lazy(
  () => import("./components/personal-apps/AppDetailsModal"),
);

export default function App() {
  const locale = useLocale();
  const navigation = useAppNavigation();
  const { route, navigate } = navigation;
  const account = useAccountController();
  const extensionSet = useExtensions();

  // Full-screen routes outside the shell (callbacks, sign-in, consent) are
  // registered by the distribution that owns them.
  const standalone = extensionSet.standaloneRoutes.find((entry) => entry.match(route));

  // A distribution's signed-out home is a page with its own chrome, so it
  // renders outside the product shell. It stands where another route would be,
  // so its title cannot come from the route alone.
  const signedOutHome = account.accountState.status === "signed_out"
    ? extensionSet.signedOutHome?.({ route, navigation, account })
    : undefined;
  const signedOutSignIn = !standalone && signedOutHome !== undefined;

  // Multi-tab, history and bookmarks need to tell the screens apart; a single
  // static title made every ato.run tab look like Discover.
  useEffect(() => {
    const next = documentTitle({
      route,
      siteName: extensionSet.labels.siteName,
      registered: extensionSet.routeTitle?.(route, navigation.homeView),
      signedOutHome: signedOutSignIn,
    });
    if (next && document.title !== next) document.title = next;
  }, [route, navigation.homeView, locale, extensionSet, signedOutSignIn]);

  if (standalone) return <>{standalone.render({ route, navigate, account })}</>;

  const detailsModal = navigation.detailState ? (
    <DeferredView
      key={`${navigation.detailState.target.kind}:${navigation.detailState.target.id}`}
      fallback={<LoadingView label="Loading app details…" />}
    >
      <AppDetailsModal
        navigation={navigation}
        accountState={account.accountState}
        onSignIn={account.handleAccountSignIn}
      />
    </DeferredView>
  ) : null;
  const overlays = (
    <>
      <AuthRecoveryDialog />
      {extensionSet.overlays.map((Overlay, index) => <Overlay key={index} />)}
    </>
  );

  if (signedOutHome !== undefined) {
    return (
      <>
        {account.signInError && (
          <ErrorBanner
            message={account.signInError}
            onDismiss={account.dismissSignInError}
          />
        )}
        {signedOutHome}
        {detailsModal}
        {overlays}
      </>
    );
  }

  const personalAppsSurface = isPersonalAppsSurface(route);

  return (
    <>
      <AccountShell
        route={route}
        discoveryState={navigation.discoveryState}
        homeView={navigation.homeView}
        onNavigate={navigate}
        user={
          account.accountState.status === "signed_in"
            ? account.accountState.session.user
            : null
        }
        // Workspaces own the whole main column, so the site footer is not
        // repeated under them.
        hideFooter={
          personalAppsSurface ||
          route === "/studio" ||
          route === "/creator" ||
          route === "/capsules" ||
          route.startsWith("/capsules/")
        }
        onSignIn={account.handleAccountSignIn}
        onSignOut={account.handleAccountSignOut}
        mainBleed={isMainBleedRoute(route)}
        headerVariant={usesOwnHeader(route) ? "hub" : "default"}
      >
        {account.signInError && (
          <ErrorBanner
            message={account.signInError}
            onDismiss={account.dismissSignInError}
          />
        )}
        <DeferredView resetKey={route}>
          <AccountRoutes
            route={route}
            navigate={navigate}
            addSource={navigation.addSource}
            homeView={navigation.homeView}
            discoveryState={navigation.discoveryState}
            account={account}
          />
        </DeferredView>
      </AccountShell>
      {detailsModal}
      {overlays}
    </>
  );
}
