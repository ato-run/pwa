/**
 * The folder dialogs: what a folder is called, where it moves to, and what
 * deleting it does.
 *
 * They are small on purpose. A name is one field; a move is the same scope's
 * tree with the folder itself and its descendants disabled; a deletion says
 * that the folder goes and the data inside does not.
 */
import { useState } from "react";
import { Folder } from "lucide-react";
import { t } from "@/i18n/locale";
import type { ExplorerFolder } from "./client";
import { Modal } from "./Modal";

function DialogActions({
  busy,
  submitLabel,
  busyLabel,
  disabled,
  danger = false,
  onCancel,
  onSubmit,
}: {
  busy: boolean;
  submitLabel: string;
  busyLabel: string;
  disabled: boolean;
  danger?: boolean;
  onCancel: () => void;
  onSubmit: () => void;
}) {
  return (
    <div className="data-explorer-dialog-actions">
      <button
        type="button"
        className="data-explorer-action"
        disabled={busy}
        onClick={onCancel}
      >
        {t("Cancel")}
      </button>
      <button
        type="button"
        className={
          danger
            ? "data-explorer-action data-explorer-action--danger"
            : "data-explorer-action data-explorer-action--primary"
        }
        disabled={busy || disabled}
        onClick={onSubmit}
      >
        {busy ? busyLabel : submitLabel}
      </button>
    </div>
  );
}

/** Create a folder, or rename one: the same small dialog with one field. */
export function FolderNameDialog({
  mode,
  initialName = "",
  busy = false,
  error = null,
  onCancel,
  onSubmit,
}: {
  mode: "create" | "rename";
  initialName?: string;
  busy?: boolean;
  error?: string | null;
  onCancel: () => void;
  onSubmit: (name: string) => void;
}) {
  const [name, setName] = useState(initialName);
  const [localError, setLocalError] = useState<string | null>(null);
  const label = mode === "create" ? t("New folder") : t("Rename folder");

  const submit = () => {
    const value = name.trim();
    if (!value || [...value].length > 100) {
      setLocalError(t("Enter a folder name of 1–100 characters."));
      return;
    }
    setLocalError(null);
    onSubmit(value);
  };

  return (
    <Modal label={label} onClose={onCancel}>
      <h3>{label}</h3>
      <input
        // A create dialog opens with the field ready; a rename keeps the name.
        autoFocus={mode === "create"}
        className="data-explorer-input"
        aria-label={t("Folder name")}
        value={name}
        maxLength={100}
        disabled={busy}
        onChange={(event) => {
          setName(event.target.value);
          setLocalError(null);
        }}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            submit();
          }
        }}
      />
      {localError ? (
        <p className="data-explorer-error" role="alert">
          {localError}
        </p>
      ) : null}
      {error ? (
        <p className="data-explorer-error" role="alert">
          {error}
        </p>
      ) : null}
      <DialogActions
        busy={busy}
        submitLabel={mode === "create" ? t("Create") : t("Save")}
        busyLabel={t("Saving…")}
        disabled={!name.trim()}
        onCancel={onCancel}
        onSubmit={submit}
      />
    </Modal>
  );
}

/** Ask before a folder and its subtree go; the data inside moves up, never away. */
export function DeleteFolderDialog({
  folderName,
  parentName,
  busy = false,
  error = null,
  onCancel,
  onConfirm,
}: {
  folderName: string;
  parentName: string;
  busy?: boolean;
  error?: string | null;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  return (
    <Modal label={t("Delete")} onClose={onCancel}>
      <h3>{t("Delete {{value0}}?", { value0: folderName })}</h3>
      <p>
        {t(
          "The folder and its subfolders are deleted. The data inside is not deleted; it moves to {{value0}}.",
          { value0: parentName },
        )}
      </p>
      {error ? (
        <p className="data-explorer-error" role="alert">
          {error}
        </p>
      ) : null}
      <DialogActions
        busy={busy}
        danger
        submitLabel={t("Delete")}
        busyLabel={t("Deleting…")}
        disabled={false}
        onCancel={onCancel}
        onSubmit={onConfirm}
      />
    </Modal>
  );
}

function MoveNodes({
  folders,
  parentId,
  depth,
  disabledIds,
  selected,
  onSelect,
}: {
  folders: readonly ExplorerFolder[];
  parentId: string | null;
  depth: number;
  disabledIds: ReadonlySet<string>;
  selected: string | null;
  onSelect: (folderId: string) => void;
}) {
  return (
    <>
      {folders
        .filter((folder) => (folder.parent_id ?? null) === parentId)
        .map((folder) => (
          <div key={folder.folder_id}>
            <button
              type="button"
              className={
                selected === folder.folder_id
                  ? "data-explorer-move-row data-explorer-move-row--selected"
                  : "data-explorer-move-row"
              }
              style={{ paddingLeft: 8 + depth * 16 }}
              aria-pressed={selected === folder.folder_id}
              disabled={disabledIds.has(folder.folder_id)}
              onClick={() => onSelect(folder.folder_id)}
            >
              <Folder aria-hidden="true" size={14} />
              <span className="data-explorer-move-name">{folder.name}</span>
            </button>
            <MoveNodes
              folders={folders}
              parentId={folder.folder_id}
              depth={depth + 1}
              disabledIds={disabledIds}
              selected={selected}
              onSelect={onSelect}
            />
          </div>
        ))}
    </>
  );
}

/** Move a folder or a Resource into another folder of its own scope, or the root. */
export function MoveDialog({
  targetName,
  rootName,
  folders,
  disabledIds,
  busy = false,
  error = null,
  onCancel,
  onConfirm,
}: {
  targetName: string;
  rootName: string;
  folders: readonly ExplorerFolder[];
  /** The moving folder itself and everything under it. */
  disabledIds: ReadonlySet<string>;
  busy?: boolean;
  error?: string | null;
  onCancel: () => void;
  onConfirm: (folderId: string | null) => void;
}) {
  // The root is the default destination: it is always offered, and a person who
  // wanted a folder picks one below.
  const [selected, setSelected] = useState<string | null>(null);
  return (
    <Modal label={t("Move")} onClose={onCancel}>
      <h3>{t("Move {{value0}}", { value0: targetName })}</h3>
      <div className="data-explorer-move-tree">
        <button
          type="button"
          className={
            selected === null
              ? "data-explorer-move-row data-explorer-move-row--selected data-explorer-move-row--root"
              : "data-explorer-move-row data-explorer-move-row--root"
          }
          aria-pressed={selected === null}
          onClick={() => setSelected(null)}
        >
          <Folder aria-hidden="true" size={14} />
          <span className="data-explorer-move-name">{rootName}</span>
        </button>
        <MoveNodes
          folders={folders}
          parentId={null}
          depth={0}
          disabledIds={disabledIds}
          selected={selected}
          onSelect={setSelected}
        />
      </div>
      {error ? (
        <p className="data-explorer-error" role="alert">
          {error}
        </p>
      ) : null}
      <DialogActions
        busy={busy}
        submitLabel={t("Move")}
        busyLabel={t("Moving…")}
        disabled={false}
        onCancel={onCancel}
        onSubmit={() => onConfirm(selected)}
      />
    </Modal>
  );
}
