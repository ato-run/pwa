// The self-hosted entry: the real application with the core extension set and
// the same-origin connection profile. Nothing platform-only is imported here;
// the build (vite.selfhost.config.ts) rejects it.
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "@/styles/tailwind.css";
import "@/styles/ato-ui.css";
import StaleBuildNotice from "@/components/StaleBuildNotice";
import { installChunkLoadRecovery } from "@/app/staleBuild";
import { prefetchAccountSession } from "@/auth/accountSession";
import { initializeLocale } from "@/i18n/locale";
import { applyTheme } from "@/theme/theme";
import { applyBranding, BRANDING_SETTLE_TIMEOUT_MS, loadBranding } from "./branding";
import { SelfhostApp } from "./SelfhostApp";

// The saved or system theme, before the first paint. The page's CSP allows no
// inline script, so this runs from the bundle rather than from the document.
applyTheme();
// A chunk from before a host upgrade that can no longer be loaded: offer a
// reload. No service worker is registered and no API contract gate runs: the
// host serves this bundle and its API from one build.
installChunkLoadRecovery();
prefetchAccountSession();

// The organization's branding comes from the host, not from this bundle: read
// it (bounded by its own timeout) beside the dictionary and apply the favicon
// and accent before the first paint. A failure is the Ato default — but not a
// final one: a host that was still starting gets one longer read after mount,
// and the brand it then returns is installed into the live extension set.
void Promise.all([initializeLocale(), loadBranding()]).then(([, branding]) => {
  applyBranding(branding);
  createRoot(document.getElementById("root")!).render(
    <StrictMode>
      <SelfhostApp
        branding={branding}
        refreshBranding={
          branding.custom
            ? undefined
            : () => loadBranding({ timeoutMs: BRANDING_SETTLE_TIMEOUT_MS })
        }
      />
      <StaleBuildNotice />
    </StrictMode>,
  );
});
