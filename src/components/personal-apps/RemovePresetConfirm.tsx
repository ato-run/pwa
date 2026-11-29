import { useExtensions } from "@/app/extensions/registry";
import { Message } from "@/i18n/Message";
/**
 * The confirmation for taking a preset off the home screen.
 *
 * A deliberate sibling of `RemoveAppConfirm`, not a variant of it. That one
 * exists to make the cost of removing an App impossible to miss: it lists
 * every set of data, totals them, and ends on "permanently deletes all of it.
 * This cannot be undone."
 *
 * For a preset each of those clauses is FALSE. Plaza has no ComputeInstance,
 * no sets of data and nothing stored per person — it is one global Lobby, and
 * removing it hides a tile the distribution that installs presets can offer
 * back. Reusing the App copy here would warn somebody about losing data that
 * does not exist, which is worse than not asking at all: it teaches people
 * that the warning they will one day see on a real App is noise.
 *
 * So the question is small, the wording says what actually happens, and the
 * button is not styled as destructive, because it is not. The way back is the
 * preset-installing distribution's own note (`library.presetRemovalNote`):
 * only it knows where the tile reappears, so a distribution that installs no
 * presets shows no note.
 */

/** Confirm hiding a preset tile — no data, no deletion, no red button. */
export default function RemovePresetConfirm({
  appName,
  onCancel,
  onRemove,
}: {
  appName: string;
  onCancel: () => void;
  onRemove: () => void;
}) {
  const note = useExtensions().library.presetRemovalNote;
  return (
    <div className="app-panel-confirm" role="alertdialog">
      <h2 className="app-panel-confirm-title"><Message message={"Remove {{value0}} from My Apps?"} values={{ value0: appName }} /></h2>
      {/* The way back, stated in the question itself: somebody deciding
          whether to remove it should not have to already know where the tile
          reappears. The distribution that installs presets supplies it. */}
      {note ? <p className="app-panel-confirm-lead"><Message message={note} /></p> : null}
      <div className="app-panel-confirm-actions">
        <button
          type="button"
          className="wizard-btn wizard-btn--ghost"
          onClick={onCancel}
        ><Message message={"Cancel"} /></button>
        <button
          type="button"
          className="wizard-btn wizard-btn--primary"
          onClick={onRemove}
        ><Message message={"Remove"} /></button>
      </div>
    </div>
  );
}
