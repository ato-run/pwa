import { t, useLocale, getLocale } from "@/i18n/locale";
import { Message } from "@/i18n/Message";
import { useDataResourcesEnabled } from "@/components/personal-apps/useDataResourcesEnabled";
/**
 * "My Data" — what a person made with an App, and where else they made some.
 *
 * ## Two things live here, and they are the same idea
 *
 * 1. **What is in this one.** A person told "your data follows your account"
 *    can otherwise never check. An unfalsifiable claim about somebody's data
 *    is worth less than no claim.
 *
 * 2. **The other sets of data in this App.** The server models five saves of
 *    2048 as five ComputeInstances of one Compute. Rendered as five tiles on
 *    the home screen, that read as five identical apps and asked a question
 *    about our database. Here it reads as what it is: one game, several saves,
 *    each with its own link.
 *
 * Storage backend is never the organising idea. `storage.kind` appears once,
 * in small print, as a fact about where the bytes are — a filesystem-backed
 * App renders through these same components.
 */

import { useEffect, useState } from "react";
import { ChevronDown, ChevronRight, ExternalLink, Loader2 } from "lucide-react";

import { appLinkProps } from "@/components/personal-apps/openApp";
import type { DataItem, DataPreview, DataStorageKind, PersonalApp } from "@/components/personal-apps/types";

/**
 * Bytes, at the precision a person cares about.
 *
 * Exported (aliased) for the Remove App confirmation, which describes each of
 * the App's data sets with the same words this panel uses.
 */
export { sizeLabel as dataSizeLabel, whenLabel as dataWhenLabel };

/** Bytes, at the precision a person cares about. */
function sizeLabel(bytes: number): string {
  if (bytes < 1024) return t("{{value0}} B", { value0: bytes });
  if (bytes < 1024 * 1024) return t("{{value0}} KB", { value0: Math.round(bytes / 1024) });
  return t("{{value0}} MB", { value0: (bytes / (1024 * 1024)).toFixed(1) });
}

function whenLabel(iso: string | null): string | null {
  if (!iso) return null;
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return null;
  const today = new Date();
  const sameDay =
    at.getFullYear() === today.getFullYear() &&
    at.getMonth() === today.getMonth() &&
    at.getDate() === today.getDate();
  if (sameDay) {
    return t("Today at {{value0}}", { value0: at.toLocaleTimeString(getLocale(), {
      hour: "numeric",
      minute: "2-digit",
    }) });
  }
  return at.toLocaleDateString(getLocale(), {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

/**
 * Where the bytes are, said plainly and only once.
 *
 * Read off the LANES rather than the legacy `storage` field. An App can keep
 * its data in `window.storage` while its BrowserState row sits empty — which
 * is how this line once read "Saved in the app" next to "Nothing saved yet"
 * for an App that was full.
 */
function storageLabel(preview: DataPreview): string {
  // A lane holds data when it lists items OR reports stored bytes. A
  // filesystem lane never lists items — its files cannot be previewed — but
  // its head revision still knows the size, and "Couldn't read it" beside a
  // real Size would claim the number on screen does not exist.
  const holding = preview.lanes.filter(
    (lane) => lane.item_count > 0 || lane.total_bytes > 0,
  );
  const unreadable = preview.lanes.filter((lane) => lane.unavailable_reason);
  if (holding.length === 0 && unreadable.length > 0) return t("Couldn't read it");
  if (holding.length === 0) return t("Nothing saved yet");
  // Both in-app lanes are, to the person reading this, "in the app". The only
  // distinction worth a different word is data that lives as files.
  return holding.every((lane) => lane.kind === "process_filesystem")
    ? t("Saved as files")
    : t("Saved in the app");
}

/** One saved value: label + summary always, full detail on expand. Exported for the App Detail Overview preview, which shows the same rows. */
export function DataRow({ item }: { item: DataItem }) {
  const [open, setOpen] = useState(false);
  return (
    <li className="data-row">
      <button
        type="button"
        className="data-row-head"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        {open ? (
          <ChevronDown size={15} aria-hidden />
        ) : (
          <ChevronRight size={15} aria-hidden />
        )}
        {/* Size before summary in the DOM so the grid's auto-placement puts
            it on the first line beside the label, and the summary — which is
            the part being read — gets the whole second line to itself. */}
        <span className="data-row-label">{item.label}</span>
        <span className="data-row-size">{sizeLabel(item.bytes)}</span>
        <span className="data-row-summary">{item.summary}</span>
      </button>
      {open ? (
        <pre className="data-row-detail">
          {item.detail}
          {item.detail_truncated ? "\n…" : ""}
        </pre>
      ) : null}
    </li>
  );
}

export function DataPanel({
  instanceId,
  preview,
  loading,
  error,
  siblings,
  onOpenSibling,
  volumeBacked = false,
  lane = null,
  pageSize,
  children,
}: {
  instanceId?: string;
  preview: DataPreview | null;
  loading: boolean;
  error: string | null;
  /** The App's other sets of data. Empty for most Apps. */
  siblings: PersonalApp[];
  onOpenSibling: (instanceId: string) => void;
  /**
   * The App's data lives in a volume on its Runner, described beside this
   * panel. The browser lanes then say nothing when empty: "Nothing saved yet"
   * would contradict the volume.
   */
  volumeBacked?: boolean;
  /**
   * Show only this lane's items. Facts still describe the whole preview;
   * the list is what filters. Null lists everything, as before.
   */
  lane?: DataStorageKind | null;
  /**
   * Page the item list instead of growing it. The API caps the listed items
   * (`items_truncated`) — paging walks what was actually returned, it does
   * not fetch more. Omitted pages everything, as before.
   */
  pageSize?: number;
  /** The Clear data control, owned by the page. */
  children: React.ReactNode;
}) {
  useLocale();
  const dataEnabled = useDataResourcesEnabled(instanceId);
  const savedAt = preview ? whenLabel(preview.updated_at) : null;
  const [page, setPage] = useState(0);
  useEffect(() => {
    setPage(0);
  }, [preview, lane, pageSize]);
  const listed = preview
    ? lane
      ? preview.items.filter((item) => item.lane === lane)
      : preview.items
    : [];
  const pageCount =
    pageSize && pageSize > 0 ? Math.max(1, Math.ceil(listed.length / pageSize)) : 1;
  const safePage = Math.min(page, pageCount - 1);
  const size = pageSize && pageSize > 0 ? pageSize : listed.length;
  const pageItems = listed.slice(safePage * size, safePage * size + size);

  return (
    <>
      {dataEnabled ? <h3><Message message={"Internal app data"} /></h3> : (
        <p className="app-panel-note app-panel-note--lead"><Message message={"Everything this app saves is kept with your account, not with this device — so it is there on your phone too."} /></p>
      )}

      {error ? (
        <p className="data-empty" role="alert">
          {t(error)}
        </p>
      ) : loading ? (
        <p className="data-empty">
          <Loader2 size={14} className="personal-apps-spin" aria-hidden />
          <Message message={"Reading…"} /></p>
      ) : preview &&
        !(
          volumeBacked &&
          preview.item_count === 0 &&
          !preview.unavailable_reason
        ) ? (
        <>
          <dl className="app-panel-facts data-facts">
            <dt><Message message={"Last saved"} /></dt>
            <dd>{savedAt ?? t("Never")}</dd>
            <dt><Message message={"Size"} /></dt>
            <dd>{sizeLabel(preview.total_bytes)}</dd>
            <dt><Message message={"Stored"} /></dt>
            <dd>{storageLabel(preview)}</dd>
          </dl>

          {/* Known data first, ALWAYS.

              An unreadable lane used to suppress the whole list, which threw
              away the readable lanes with it — the opposite of the reason the
              preview was made multi-lane. One broken lane must cost exactly
              what it broke, and nothing else. Only when nothing at all could
              be read does the reason stand on its own. */}
          {preview.item_count === 0 ? (
            preview.unavailable_reason ? (
              // Not the same as "you have no data", and it must not read as it.
              <p className="data-empty">{preview.unavailable_reason}</p>
            ) : (
              <p className="data-empty"><Message message={"Nothing saved yet. Use the app and whatever it keeps shows up here."} /></p>
            )
          ) : (
            <>
              <ul className="data-list">
                {pageItems.map((item) => (
                  <DataRow key={`${item.lane}:${item.id}`} item={item} />
                ))}
              </ul>
              {lane &&
              listed.length === 0 &&
              preview.items.length > 0 ? (
                <p className="data-empty"><Message message={"Nothing in this lane."} /></p>
              ) : null}
              {pageCount > 1 ? (
                <div className="data-pages" role="navigation" aria-label={t("Saved items pages")}>
                  <button
                    type="button"
                    className="wizard-btn wizard-btn--ghost data-page-btn"
                    disabled={safePage === 0}
                    onClick={() => setPage(safePage - 1)}
                    aria-label={t("Previous items page")}
                  ><Message message={"← Prev"} /></button>
                  <span className="data-page-status" role="status">
                    {listed.length === 0
                      ? t("0 of 0")
                      : t("{{value0}}–{{value1}} of {{value2}}", { value0: safePage * size + 1, value1: Math.min(listed.length, safePage * size + size), value2: listed.length })}
                  </span>
                  <button
                    type="button"
                    className="wizard-btn wizard-btn--ghost data-page-btn"
                    disabled={safePage >= pageCount - 1}
                    onClick={() => setPage(safePage + 1)}
                    aria-label={t("Next items page")}
                  ><Message message={"Next →"} /></button>
                </div>
              ) : null}
              {preview.unavailable_reason ? (
                // Beside the data, not instead of it: what is listed is real,
                // and there may be more that this build cannot read.
                <p className="data-empty" role="status"><Message message={"Some saved data couldn’t be read. {{value0}}"} values={{ value0: preview.unavailable_reason }} /></p>
              ) : null}
              {!lane && preview.items_truncated ? (
                <p className="data-empty"><Message message={"Showing {{value0}} of {{value1}}."} values={{ value0: preview.items.length, value1: preview.item_count }} /></p>
              ) : null}
            </>
          )}
        </>
      ) : null}

      {siblings.length > 0 ? (
        <div className="data-siblings">
          <p className="data-siblings-title"><Message message={"This app holds {{value0}} separate sets of data"} values={{ value0: siblings.length + 1 }} /></p>
          <p className="app-panel-note app-panel-note--lead"><Message message={"Same app, different data — each with its own link."} /></p>
          <ul className="data-sibling-list">
            {siblings.map((sibling) => (
              <li key={sibling.instance_id} className="data-sibling">
                <button
                  type="button"
                  className="data-sibling-main"
                  onClick={() => onOpenSibling(sibling.instance_id)}
                >
                  <span className="data-sibling-when"><Message message={"Started {{value0}}"} values={{ value0: whenLabel(sibling.created_at) ?? "—" }} /></span>
                  <span className="data-sibling-host">{sibling.host_slug}</span>
                </button>
                <a
                  className="data-sibling-open"
                  {...appLinkProps(sibling.app_url)}
                  aria-label={t("Open the data started {{value0}}", { value0: whenLabel(sibling.created_at) ?? "" })}
                >
                  <ExternalLink size={15} aria-hidden />
                </a>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {children}
    </>
  );
}
