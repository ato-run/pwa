import { useState } from "react";
import { Loader2, Play } from "lucide-react";
import { t, useLocale } from "@/i18n/locale";
import { Message } from "@/i18n/Message";
import type { InstanceDetailsProps } from "@/app/extensions/types";
import { AppIcon } from "@/components/personal-apps/AppIcon";
import AppOpenLink from "@/components/personal-apps/AppOpenLink";
import { iconImageUrl } from "@/components/personal-apps/computeClient";
import { removeMyAppInstances, refreshMyApps } from "@/components/personal-apps/myAppsStore";
import InstanceControls, { useOwnedInstance } from "@/selfhost/InstanceControls";
import {
  AiPromptButton,
  AiPromptFeedback,
  useAiPromptCopy,
} from "@/components/aiConnection/AiPromptCopy";
import AppDetailsHeader from "./AppDetailsHeader";

/**
 * The core details sheet for one owned instance: open it, and operate it
 * (run, keep running or stop, checkpoint and restore, delete data, remove).
 * It reads only what every API that serves a Library serves — the Library
 * listing, the instance's data summary and its staged import.
 */
export default function InstanceSettingsContent({
  instanceId,
  onBack,
  onDeleted,
}: InstanceDetailsProps) {
  useLocale();
  const aiPrompt = useAiPromptCopy();
  const [revision, setRevision] = useState(0);
  const { loaded, error } = useOwnedInstance(instanceId, revision);
  const reload = () => setRevision((value) => value + 1);
  if (error) {
    return (
      <>
        <AppDetailsHeader name={t("App details")} onClose={onBack} />
        <div className="wizard-alert wizard-alert--danger" role="alert">{error}</div>
        <button type="button" className="app-details-action" onClick={reload}><Message message={"Try again"} /></button>
      </>
    );
  }
  if (!loaded) {
    return (
      <>
        <AppDetailsHeader name={t("App details")} onClose={onBack} />
        <p role="status"><Loader2 size={16} className="personal-apps-spin" aria-hidden /> <Message message={"Loading…"} /></p>
      </>
    );
  }
  const { app } = loaded;
  return (
    <>
      <AppDetailsHeader
        name={app.display_name}
        icon={(
          <AppIcon
            name={app.display_name}
            seed={app.compute_id}
            size={40}
            color={app.icon_color}
            glyph={app.icon_glyph}
            imageUrl={iconImageUrl(app.icon_image_path)}
            listingIconUrl={app.listing_icon_url}
          />
        )}
        actions={(
          <>
            <AppOpenLink
              app={app}
              className="app-details-action app-details-action--primary app-detail-open"
              ariaLabel={t("Open my app")}
            >
              <Play size={17} aria-hidden="true" />
              <Message message={"Open"} />
            </AppOpenLink>
            <AiPromptButton
              className="app-details-action app-detail-use-with-ai"
              onClick={() =>
                aiPrompt.copyAppPrompt({
                  appName: app.display_name,
                  instanceId: app.instance_id,
                  appUrl: app.app_url || null,
                })
              }
            />
          </>
        )}
        onClose={onBack}
      />
      <AiPromptFeedback
        feedback={aiPrompt.feedback}
        onDismiss={aiPrompt.dismiss}
      />
      <InstanceControls
        loaded={loaded}
        onChanged={() => {
          reload();
          void refreshMyApps({ force: true });
        }}
        onRemoved={() => {
          // Off the home screen now; the next revalidation agrees.
          removeMyAppInstances([instanceId]);
          void refreshMyApps({ force: true });
          onDeleted();
        }}
      />
    </>
  );
}
