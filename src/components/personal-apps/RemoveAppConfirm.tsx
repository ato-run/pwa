import { t, useLocale } from "@/i18n/locale";
import { Message } from "@/i18n/Message";
import { useDataResourcesEnabled } from "@/components/personal-apps/useDataResourcesEnabled";
/**
 * The Remove App confirmation.
 *
 * Extracted so the two places that can remove an App — the detail screen and
 * the tile's own menu — ask the same question with the same words. A second,
 * lighter confirmation written for the menu would be the more dangerous one:
 * removing from a launcher tile is exactly where somebody is least likely to
 * be thinking about how much is inside.
 *
 * It lists every set, including the ones it could not read, because a set that
 * failed to load is still a set that gets deleted.
 */
import { dataSizeLabel, dataWhenLabel } from "@/components/personal-apps/DataPanel";
import type { DataPreview, PersonalApp } from "@/components/personal-apps/types";

/**
 * One set of data inside the Remove App confirmation: which set it is and
 * what removing would delete with it. `pending` means still being read;
 * `failed` means it could not be read at all — removing still deletes it, and
 * the row says so rather than pretending the set is empty.
 */
export interface RemoveSet {
  instance: PersonalApp;
  preview: DataPreview | null;
  pending: boolean;
  failed: boolean;
}

function removeSetLabel(instance: PersonalApp): string {
  return t("Started {{value0}}", { value0: dataWhenLabel(instance.created_at) ?? "—" });
}

/** The Remove App confirmation: every set the App holds, and that all go. */
export default function RemoveAppConfirm({
  appName,
  sets,
  busy,
  onCancel,
  onRemove,
}: {
  appName: string;
  sets: RemoveSet[];
  busy: boolean;
  onCancel: () => void;
  onRemove: () => void;
}) {
  useLocale();
  const dataEnabled = useDataResourcesEnabled(sets[0]?.instance.instance_id);
  // A set whose preview came back at all contributes what it DID read. It
  // used to be excluded outright the moment any one of its lanes was
  // unreadable, so a single broken lane erased known data from the panel
  // somebody uses to decide whether deleting is safe — understating, in the
  // one place that must never understate.
  const counted = sets.filter((set) => set.preview);
  const totalItems = counted.reduce(
    (sum, set) => sum + (set.preview?.item_count ?? 0),
    0,
  );
  const totalBytes = counted.reduce(
    (sum, set) => sum + (set.preview?.total_bytes ?? 0),
    0,
  );
  /**
   * Any set we could not fully read makes the totals a FLOOR, not a total.
   * Printing "Total: 1 item (233 B)" when a lane failed would state a number
   * nobody can stand behind, immediately above an irreversible delete.
   */
  const partial = sets.some(
    (set) => !set.preview || set.failed || set.preview.unavailable_reason,
  );

  return (
    <div className="app-panel-confirm" role="alertdialog">
      {/* A heading, not another sentence in the same voice. The question being
          asked is the one thing on this panel that has to be read. */}
      <h2 className="app-panel-confirm-title"><Message message={"Remove {{value0}}?"} values={{ value0: appName }} /></h2>
      {/* `sets.length` counts Instances, not saves. Calling one Instance
          "1 saved data set" told somebody they had data when the App had
          never saved anything — on the panel that asks them to approve a
          permanent delete. The count says how many sets there are; what is
          actually in them is the list below, per set. */}
      <p className="app-panel-confirm-lead">
        {sets.length === 1
          ? t("It has 1 data set.")
          : t("It has {{value0}} data sets.", { value0: sets.length })}
      </p>
      <ul className="data-list">
        {sets.map((set) => {
          const detail = set.pending ? (
            "Reading…"
          ) : set.failed || !set.preview ? (
            "Couldn't read this set — removing still deletes it."
          ) : set.preview.item_count === 0 ? (
            set.preview.unavailable_reason ? (
              set.preview.unavailable_reason
            ) : (
              "Nothing saved in it yet."
            )
          ) : (
            <>
              {set.preview.item_count}{" "}
              {set.preview.item_count === 1 ? t("item") : t("items")} (
              {dataSizeLabel(set.preview.total_bytes)})
              {set.preview.items.length > 0
                ? ` — ${set.preview.items
                    .slice(0, 3)
                    .map((item) => item.label)
                    .join(", ")}${set.preview.items.length > 3 ? ", …" : ""}`
                : ""}
              {/* Named beside what WAS read, because both are true and the
                  delete takes all of it either way. */}
              {set.preview.unavailable_reason
                ? t(" — additional saved data couldn’t be read; removing still deletes it.")
                : ""}
            </>
          );
          return (
            <li key={set.instance.instance_id} className="data-row">
              <span className="data-row-label">
                {removeSetLabel(set.instance)}
              </span>
              <span className="data-row-summary">{detail}</span>
            </li>
          );
        })}
      </ul>
      {sets.length > 1 && counted.length > 0 ? (
        <p className="app-panel-note">
          {partial ? t("Known total") : t("Total")}: {totalItems}{" "}
          {totalItems === 1 ? t("item") : t("items")} ({dataSizeLabel(totalBytes)})
          {partial ? t(", and more that couldn’t be read.") : "."}
        </p>
      ) : null}
      <p className="app-panel-confirm-warning">
        {dataEnabled
          ? t("Removing this app permanently deletes its internal app data. This cannot be undone.")
          : t("Removing this app permanently deletes all of it. This cannot be undone.")}
      </p>
      {dataEnabled && (
        <p className="app-panel-note"><Message message={"Connected independent data will remain. Its app connections will be removed."} /></p>
      )}
      <div className="app-panel-confirm-actions">
        <button
          type="button"
          className="wizard-btn wizard-btn--ghost"
          disabled={busy}
          onClick={onCancel}
        ><Message message={"Cancel"} /></button>
        <button
          type="button"
          className="wizard-btn wizard-btn--danger"
          disabled={busy}
          onClick={onRemove}
        >
          {busy ? t("Removing…") : t("Remove app")}
        </button>
      </div>
    </div>
  );
}
