/**
 * Square-crop geometry for icon uploads. Pure functions over natural-pixel
 * coordinates — no DOM, no Canvas — so the clamp/zoom/pan rules are fully
 * unit-testable in node. The dialog maps pointer input onto these; the
 * encoder consumes the resulting rect.
 */

export type ImageBounds = { width: number; height: number };

/** Square selection in source pixels: top-left + side length. */
export type SquareCrop = { x: number; y: number; size: number };

/** Output sizes the encoder may emit (512 first, 384 only as fallback). */
export const ICON_OUTPUT_SIZES = [512, 384] as const;

/** Smallest selectable side, so a 1px slip cannot produce a blown-up icon. */
export const MIN_CROP_SIDE = 64;

function clampNumber(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** Largest centered square: the starting selection for every icon. */
export function centerSquare(bounds: ImageBounds): SquareCrop {
  const size = Math.max(1, Math.min(bounds.width, bounds.height));
  return {
    x: Math.max(0, Math.floor((bounds.width - size) / 2)),
    y: Math.max(0, Math.floor((bounds.height - size) / 2)),
    size,
  };
}

/** Smallest side the user may zoom into for the given image. */
export function minCropSide(bounds: ImageBounds): number {
  return Math.max(1, Math.min(MIN_CROP_SIDE, Math.min(bounds.width, bounds.height)));
}

/** Clamp a rect into the image: size within [min, shortSide], origin inside. */
export function clampSquare(
  crop: SquareCrop,
  bounds: ImageBounds,
): SquareCrop {
  const shortSide = Math.max(1, Math.min(bounds.width, bounds.height));
  const size = clampNumber(
    Math.round(crop.size),
    minCropSide(bounds),
    shortSide,
  );
  return {
    size,
    x: clampNumber(Math.round(crop.x), 0, Math.max(0, bounds.width - size)),
    y: clampNumber(Math.round(crop.y), 0, Math.max(0, bounds.height - size)),
  };
}

/** Move the selection by a source-pixel delta, staying inside the image. */
export function panSquare(
  crop: SquareCrop,
  bounds: ImageBounds,
  dx: number,
  dy: number,
): SquareCrop {
  return clampSquare({ ...crop, x: crop.x + dx, y: crop.y + dy }, bounds);
}

/**
 * Resize the selection around its center (the zoom slider). `nextSize` is
 * the desired side in source pixels; the result is clamped into the image.
 */
export function zoomSquare(
  crop: SquareCrop,
  bounds: ImageBounds,
  nextSize: number,
): SquareCrop {
  const centerX = crop.x + crop.size / 2;
  const centerY = crop.y + crop.size / 2;
  return clampSquare(
    { x: centerX - nextSize / 2, y: centerY - nextSize / 2, size: nextSize },
    bounds,
  );
}
