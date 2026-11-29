import { Fragment, type ReactNode } from "react";
import type { AccountUser } from "../auth/accountTypes";
import type { DiscoveryUrlState } from "@/app/routing/appTargets";
import type { HomeView } from "./personal-apps/homeView";
import { useExtensions } from "@/app/extensions/registry";
import type { ShellContext } from "@/app/extensions/types";
import CoreHeader from "./shell/ShellHeader";
import SettingsLayout from "./settings/SettingsLayout";

interface AccountShellProps {
  discoveryState?: DiscoveryUrlState | null;
  homeView?: HomeView;
  route: string;
  onNavigate: (
    route: string,
    opts?: {
      source?: string;
      runId?: string;
      pick?: boolean;
      replace?: boolean;
      launchIntent?: { target: string; ref?: string };
    },
  ) => void;
  user?: AccountUser | null;
  /** Remove the main-content padding (e.g. for a full-bleed app frame). */
  mainBleed?: boolean;
  /** Sign-in entry point for the gallery header's signed-out state. Falls
   *  back to navigating to /settings when absent. */
  onSignIn?: () => void;
  /** Sign-out entry point for the gallery header's avatar menu. */
  onSignOut?: () => void;
  /** Hide the shared site footer on Personal Apps workspaces. Header is shared across routes. */
  hideFooter?: boolean;
  /** Which header chrome this screen wants: the shared gallery header or a
   *  screen's own breadcrumb header. */
  headerVariant?: "default" | "hub";
  children: ReactNode;
}

function PlainFrame({ children }: { children: ReactNode }) {
  return <Fragment>{children}</Fragment>;
}

/**
 * The product shell: sticky top header, no sidebar, the screen in the main
 * column. The header, the providers around it, the overlays and the footer
 * are the installed extension set's; with the core alone it is the header
 * with Library and the account control.
 */
export default function AccountShell({
  route,
  discoveryState = null,
  homeView = "split",
  onNavigate,
  user,
  mainBleed,
  onSignIn,
  onSignOut,
  hideFooter = false,
  headerVariant = "default",
  children,
}: AccountShellProps) {
  const { shell, header } = useExtensions();
  const settingsActive =
    route === "/settings" || route.startsWith("/settings/");
  const content = settingsActive ? (
    <SettingsLayout key={user?.id ?? "signed-out"} route={route}>
      {children}
    </SettingsLayout>
  ) : (
    children
  );
  const context: ShellContext = {
    route,
    discoveryState,
    homeView,
    onNavigate,
    user: user ?? null,
  };
  const headerState = shell.headerState?.(context) ?? {
    activeSection: route === "/"
      ? "library"
      : (header.navItems.find((item) => item.route === route)?.id ?? null),
    scrollHeaderScreen: null,
  };
  const Frame = shell.Frame ?? PlainFrame;
  const Header = shell.Header ?? CoreHeader;
  const Footer = shell.Footer;
  const Overlays = shell.Overlays;
  // A distribution may draw the main column as a workspace (a rail of tabs
  // beside the route's screen). The hosted set does not, and its shell is the
  // same component it always was.
  const Workspace = shell.Workspace;
  const galleryShellClassName = [
    "app-shell",
    "app-shell--gallery",
    settingsActive ? "app-shell--settings" : null,
    Workspace ? "app-shell--workspace" : null,
  ]
    .filter(Boolean)
    .join(" ");
  return (
    <Frame {...context}>
      <div className={galleryShellClassName}>
        <Header
          activeSection={headerState.activeSection}
          scrollHeaderScreen={headerState.scrollHeaderScreen}
          onNavigate={onNavigate}
          user={user}
          onSignIn={onSignIn}
          onSignOut={onSignOut}
          variant={headerVariant}
        />
        <main
          className={`main-content ${mainBleed ? "main-content--bleed" : ""}`}
        >
          <div className="main-content__body">
            {Workspace ? (
              <Workspace
                route={route}
                onNavigate={onNavigate}
                user={user ?? null}
              >
                {content}
              </Workspace>
            ) : (
              content
            )}
          </div>
          {hideFooter || !Footer ? null : <Footer />}
        </main>
        {Overlays ? <Overlays {...context} /> : null}
      </div>
    </Frame>
  );
}
