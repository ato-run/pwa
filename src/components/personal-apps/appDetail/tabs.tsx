import { t, useLocale, getLocale } from "@/i18n/locale";
import { Message } from "@/i18n/Message";
/**
 * The App Detail screen's top-level tabs. One screen, four reaches — the
 * header (icon, title, Edit/Open/Share) stays put while the content below
 * swaps. The active tab rides in the URL (`?tab=`) so reloads and deep links
 * land on the same tab; the page also answers `popstate` for Back/forward.
 */

import type { KeyboardEvent } from "react";
import {
  Code2,
  Database,
  Info,
  MessageCircle,
  Settings,
  ShieldCheck,
} from "lucide-react";
import { actionCount } from "./AppLikeButton";
export type DetailTab =
  "overview" | "comments" | "app" | "data" | "permissions" | "source";

export const DETAIL_TABS: DetailTab[] = [
  "overview",
  "app",
  "source",
  "data",
  "permissions",
];

const TAB_LABELS: Record<DetailTab, string> = {
  overview: "About",
  comments: "Comments",
  app: "App",
  source: "Source",
  data: "Data",
  permissions: "Permissions",
};

export function tabLabel(tab: DetailTab): string {
  return TAB_LABELS[tab];
}

/** Unknown or unauthorized tab values fall back to Overview, never nowhere. */
export function readDetailTab(
  search: string,
  options?: { isOwner?: boolean; canReadSource?: boolean },
): DetailTab {
  const raw = new URLSearchParams(search).get("tab");
  if (raw === "app" || raw === "data") return raw;
  if (raw === "source" && options?.canReadSource) return raw;
  if (raw === "permissions" && options?.isOwner) return raw;
  return "overview";
}

export function detailTabRoute(instanceId: string, tab: DetailTab): string {
  return `/?view=discover&detail=${encodeURIComponent(`instance:${instanceId}`)}&tab=${tab}`;
}

/** Short calendar date, or an em dash when the value is not a date. */
export function whenLabel(iso: string): string {
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return "—";
  return at.toLocaleDateString(getLocale(), {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

export function handleDetailTabKeys(event: KeyboardEvent<HTMLElement>) {
  if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
  const tabs = Array.from(
    event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]'),
  );
  const current = tabs.indexOf(
    (event.target as Element).closest('[role="tab"]') as HTMLButtonElement,
  );
  if (current < 0 || tabs.length === 0) return;
  event.preventDefault();
  const next =
    event.key === "Home"
      ? 0
      : event.key === "End"
        ? tabs.length - 1
        : (current + (event.key === "ArrowRight" ? 1 : -1) + tabs.length) %
          tabs.length;
  tabs[next].focus();
  tabs[next].click();
}

export function DetailTabBar({
  active,
  isOwner,
  onSelect,
  commentsCount,
  onComments,
  canReadSource = false,
}: {
  active: DetailTab | "comments";
  isOwner: boolean;
  onSelect: (tab: DetailTab) => void;
  commentsCount?: number | null;
  onComments?: () => void;
  canReadSource?: boolean;
}) {
  useLocale();
  return (
    <nav
      className="detail-tabs"
      role="tablist"
      aria-label={t("App detail sections")}
      onKeyDown={handleDetailTabKeys}
    >
      {DETAIL_TABS.filter((tab) => (tab !== "permissions" || isOwner) && (tab !== "source" || canReadSource)).map(
        (tab) => (
          <span className="detail-tab-slot" key={tab}>
            <button
              key={tab}
              type="button"
              role="tab"
              aria-selected={active === tab}
              tabIndex={active === tab ? 0 : -1}
              className={
                active === tab ? "detail-tab detail-tab--active" : "detail-tab"
              }
              onClick={() => onSelect(tab)}
            >
              {tab === "overview" ? (
                <Info size={17} aria-hidden="true" />
              ) : tab === "app" ? (
                <Settings size={17} aria-hidden="true" />
              ) : tab === "source" ? (
                <Code2 size={17} aria-hidden="true" />
              ) : tab === "data" ? (
                <Database size={17} aria-hidden="true" />
              ) : (
                <ShieldCheck size={17} aria-hidden="true" />
              )}
              {t(TAB_LABELS[tab])}
            </button>
            {tab === "overview" && onComments ? (
              <button
                type="button"
                role="tab"
                className={`detail-tab${active === "comments" ? " detail-tab--active" : ""}`}
                aria-selected={active === "comments"}
                tabIndex={active === "comments" ? 0 : -1}
                onClick={onComments}
              >
                <MessageCircle size={17} aria-hidden="true" />
                <Message message={"Comments"} />{actionCount(commentsCount)}
              </button>
            ) : null}
          </span>
        ),
      )}
    </nav>
  );
}
