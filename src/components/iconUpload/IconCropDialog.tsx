import { t, useLocale } from "@/i18n/locale";
import { Message } from "@/i18n/Message";
/**
 * Square-crop dialog for icon uploads. Loaded via `React.lazy` so the only
 * image-editing UI in the PWA never enters the initial bundle — it is
 * fetched when the user picks an icon file.
 *
 * The dialog only collects a `SquareCrop` in source pixels. Encoding to
 * NormalizedIconV1 happens in the caller (`encodeIconFromCrop`), so a
 * dialog failure can never silently fall back to uploading the raw file:
 * without a confirmed crop there is nothing to upload.
 */

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";

import {
  centerSquare,
  minCropSide,
  panSquare,
  zoomSquare,
  type SquareCrop,
} from "./cropGeometry";

export type IconCropDialogProps = {
  children?: ReactNode;
  /** Object URL of the picked file (owned by the caller). */
  imageUrl: string;
  fileName: string;
  subject?: "icon" | "profile picture";
  /** While the caller encodes/uploads: buttons freeze, dialog stays. */
  confirming?: boolean;
  /** A failed encode/upload from the caller. Shown next to the buttons with
   *  `role="alert"`, and the dialog stays open so the person can adjust the
   *  crop or cancel — on a phone the page behind the dialog is not visible. */
  error?: string;
  onConfirm: (crop: SquareCrop) => void;
  onCancel: () => void;
};

export default function IconCropDialog({
  children,
  imageUrl,
  fileName,
  subject = "icon",
  confirming = false,
  error,
  onConfirm,
  onCancel,
}: IconCropDialogProps) {
  useLocale();
  const imgRef = useRef<HTMLImageElement | null>(null);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<{ x: number; y: number } | null>(null);
  const [natural, setNatural] = useState<{
    width: number;
    height: number;
  } | null>(null);
  const [crop, setCrop] = useState<SquareCrop | null>(null);
  const [loadError, setLoadError] = useState(false);
  // Re-measure after layout so the overlay matches the rendered image.
  const [, setLayoutTick] = useState(0);

  useEffect(() => {
    dialogRef.current?.focus();
  }, []);

  useEffect(() => {
    if (confirming) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onCancel();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [confirming, onCancel]);

  useEffect(() => {
    if (!natural) return;
    setLayoutTick((tick) => tick + 1);
    const onResize = () => setLayoutTick((tick) => tick + 1);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [natural, imageUrl]);

  const onImageLoad = useCallback(() => {
    const img = imgRef.current;
    if (!img || img.naturalWidth < 1 || img.naturalHeight < 1) {
      setLoadError(true);
      return;
    }
    const bounds = { width: img.naturalWidth, height: img.naturalHeight };
    setNatural(bounds);
    setCrop((previous) => previous ?? centerSquare(bounds));
  }, []);

  const onPointerDown = useCallback(
    (event: React.PointerEvent) => {
      if (confirming || !crop) return;
      dragRef.current = { x: event.clientX, y: event.clientY };
      (event.target as HTMLElement).setPointerCapture?.(event.pointerId);
    },
    [confirming, crop],
  );

  const onPointerMove = useCallback(
    (event: React.PointerEvent) => {
      const start = dragRef.current;
      const img = imgRef.current;
      if (
        !start ||
        !crop ||
        !natural ||
        confirming ||
        !img ||
        img.clientWidth < 1
      ) {
        return;
      }
      const factor = natural.width / img.clientWidth;
      setCrop(
        panSquare(
          crop,
          natural,
          (event.clientX - start.x) * factor,
          (event.clientY - start.y) * factor,
        ),
      );
      dragRef.current = { x: event.clientX, y: event.clientY };
    },
    [confirming, crop, natural],
  );

  const endDrag = useCallback(() => {
    dragRef.current = null;
  }, []);

  const boxWidth = imgRef.current?.clientWidth ?? 0;
  const factor =
    natural && crop && !loadError && boxWidth > 0
      ? boxWidth / natural.width
      : 0;
  const minSide = natural ? minCropSide(natural) : 0;
  const maxSide = natural ? Math.min(natural.width, natural.height) : 0;
  const selection = natural && crop && !loadError ? { natural, crop } : null;

  return (
    <div
      className="icon-crop-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={
        subject === "icon"
          ? t("Choose the square icon area")
          : t("Crop your profile picture")
      }
    >
      <div ref={dialogRef} tabIndex={-1} className="icon-crop-dialog">
        <p className="wizard-label">
          {subject === "icon" ? t("Square icon") : t("Profile picture")}
        </p>
        {loadError ? (
          <>
            <p className="wizard-alert wizard-alert--danger" role="alert"><Message message={"That file could not be read as a picture."} /></p>
            <button
              type="button"
              className="wizard-btn wizard-btn--ghost"
              onClick={onCancel}
            ><Message message={"Back"} /></button>
          </>
        ) : (
          <>
            <p className="wizard-field-hint"><Message message={"{{value0}} — drag to move, slide to zoom. Saved as a 512×512 icon."} values={{ value0: fileName }} /></p>
            <div className="icon-crop-frame">
              <img
                ref={imgRef}
                src={imageUrl}
                alt={t("Icon source")}
                className="icon-crop-image"
                draggable={false}
                onLoad={onImageLoad}
                onError={() => setLoadError(true)}
              />
              {selection && factor > 0 ? (
                <div
                  className="icon-crop-selection"
                  role="slider"
                  aria-label={t("Icon area")}
                  aria-valuemin={minSide}
                  aria-valuemax={maxSide}
                  aria-valuenow={Math.round(selection.crop.size)}
                  tabIndex={confirming ? -1 : 0}
                  style={{
                    width: `${selection.crop.size * factor}px`,
                    height: `${selection.crop.size * factor}px`,
                    left: `${selection.crop.x * factor}px`,
                    top: `${selection.crop.y * factor}px`,
                  }}
                  onPointerDown={onPointerDown}
                  onPointerMove={onPointerMove}
                  onPointerUp={endDrag}
                  onPointerCancel={endDrag}
                />
              ) : null}
            </div>
            {selection ? (
              <>
                <label className="wizard-field">
                  <span className="wizard-field-label"><Message message={"Zoom"} /></span>
                  <input
                    type="range"
                    min={minSide}
                    max={maxSide}
                    value={Math.round(selection.crop.size)}
                    disabled={confirming}
                    onChange={(event) =>
                      setCrop(
                        zoomSquare(
                          selection.crop,
                          selection.natural,
                          Number(event.target.value),
                        ),
                      )
                    }
                  />
                </label>
                {error ? (
                  <p className="wizard-alert wizard-alert--danger" role="alert">
                    <Message message={error} />
                  </p>
                ) : null}
                <div className="icon-crop-actions">
                  <button
                    type="button"
                    className="wizard-btn wizard-btn--primary"
                    disabled={confirming}
                    onClick={() => onConfirm(selection.crop)}
                  >
                    {confirming ? t("Preparing…") : t("Use this {{value0}}", { value0: subject })}
                  </button>
                  <button
                    type="button"
                    className="wizard-btn wizard-btn--ghost"
                    disabled={confirming}
                    onClick={onCancel}
                  ><Message message={"Cancel"} /></button>
                </div>
              </>
            ) : null}
          </>
        )}
        {children}
      </div>
    </div>
  );
}
