import { t, useLocale } from "@/i18n/locale";
import { Message } from "@/i18n/Message";
import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import AppDetailsHeader from "./appDetail/AppDetailsHeader";
import type { AccountAuthState } from "@/auth/accountTypes";
import type { AppNavigation } from "@/app/routing/useAppNavigation";
import { useExtensions } from "@/app/extensions/registry";
import InstanceSettingsContent from "./appDetail/InstanceSettingsContent";
import "./appDetail/detailsModal.css";

/** Mounted beside the workspace. Opening it never replaces or re-keys a player. */
export default function AppDetailsModal({
  navigation,
  accountState,
  onSignIn,
}: {
  navigation: AppNavigation;
  accountState: AccountAuthState;
  onSignIn: () => void;
}) {
  useLocale();
  const { details } = useExtensions();
  const dialog = useRef<HTMLDialogElement>(null);
  const close = useRef(navigation.closeDetails);
  close.current = navigation.closeDetails;
  const state = navigation.detailState;
  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    const previous = document.activeElement as HTMLElement | null;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    if (typeof element.showModal === "function") element.showModal();
    else element.setAttribute("open", "");
    // Keep the initial focus on the dialog itself: focusing the first control
    // painted a permanent pink ring on Close for pointer users. Tab still
    // reaches Close first, and only then shows a focus-visible ring.
    element.focus({ preventScroll: true });
    // The dialog is portaled to body, so the app shell behind it can be inert:
    // no hidden tab stops or click targets leak through the sheet.
    const shell = document.querySelector(".app-shell");
    shell?.setAttribute("inert", "");
    shell?.setAttribute("aria-hidden", "true");
    return () => {
      shell?.removeAttribute("inert");
      shell?.removeAttribute("aria-hidden");
      document.body.style.overflow = overflow;
      if (typeof element.close === "function") element.close();
      if (previous?.isConnected) previous.focus({ preventScroll: true });
    };
  }, []);
  const signedIn = accountState.status === "signed_in";
  if (!state) return null;
  const Instance = details.Instance ?? InstanceSettingsContent;
  const Public = details.Public;
  const managed = state.target.kind === "instance";
  return createPortal(
    <dialog
      ref={dialog}
      className="app-details-modal"
      aria-label={t("App details")}
      aria-modal="true"
      tabIndex={-1}
      onKeyDown={(event) => {
        if (event.key !== "Tab") return;
        const controls = Array.from(
          event.currentTarget.querySelectorAll<HTMLElement>(
            'button:not(:disabled), a[href], input:not(:disabled), textarea:not(:disabled), select:not(:disabled), [tabindex="0"]',
          ),
        ).filter((node) => node.getClientRects().length > 0);
        const first = controls[0],
          last = controls.at(-1);
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last?.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first?.focus();
        }
      }}
      onCancel={(event) => {
        event.preventDefault();
        close.current();
      }}
    >
      <div className="app-details-modal-body">
        {managed ? (
          accountState.status === "loading" ? (
            <>
              <AppDetailsHeader
                name="Your app"
                onClose={navigation.closeDetails}
              />
              <p role="status"><Message message={"Checking access…"} /></p>
            </>
          ) : !signedIn ? (
            <>
              <AppDetailsHeader
                name="Your app"
                onClose={navigation.closeDetails}
              />
              <button className="app-details-action" onClick={onSignIn}><Message message={"Sign in to view your app"} /></button>
            </>
          ) : (
            <Instance
              key={`${accountState.session.user.id}:${state.target.id}`}
              userId={accountState.session.user.id}
              instanceId={state.target.id}
              activeTab={state.tab === "reviews" ? "overview" : state.tab}
              onSelectTab={navigation.setDetailTab}
              onBack={navigation.closeDetails}
              onDeleted={navigation.closeDetails}
              onOpenSibling={(id) =>
                navigation.openDetails({ kind: "instance", id })
              }
              onNavigate={navigation.navigate}
            />
          )
        ) : Public ? (
          <Public
            state={state}
            navigation={navigation}
            accountState={accountState}
            onSignIn={onSignIn}
          />
        ) : (
          // Only owned instances have details in this distribution.
          <>
            <AppDetailsHeader name={t("App details")} onClose={navigation.closeDetails} />
            <p role="status"><Message message={"This app isn't available."} /></p>
          </>
        )}
      </div>
    </dialog>,
    document.body,
  );
}
