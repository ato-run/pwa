import { useExtensions } from "@/app/extensions/registry";
import { Message } from "@/i18n/Message";

/**
 * The hosted deployment's own label (see platform/extensions.tsx). Its consent
 * screens keep the product wording they have always shown; an installation
 * names itself with the site name its extension set carries.
 */
const HOSTED_SITE_NAME = "ato.run";

/** The deployment's own name, as the way home, above a consent screen. */
export function ConsentBrand() {
  const siteName = useExtensions().labels.siteName;
  return (
    <a href="/" className="mcp-consent-brand">
      <Message message={siteName} />
    </a>
  );
}

/**
 * The account block's eyebrow. The hosted product keeps "ATO.RUN ACCOUNT";
 * every other deployment names the installation from the same
 * `labels.siteName` the brand uses, in the reader's language.
 */
export function ConsentAccountEyebrow() {
  const siteName = useExtensions().labels.siteName;
  return (
    <span className="settings-eyebrow">
      {siteName === HOSTED_SITE_NAME ? (
        <Message message={"ATO.RUN ACCOUNT"} />
      ) : (
        <Message message={"{{value0}} account"} values={{ value0: siteName }} />
      )}
    </span>
  );
}
