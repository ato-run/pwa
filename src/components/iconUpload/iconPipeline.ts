/**
 * Client-side icon pipeline: decode → (dialog collects a square crop) →
 * resize + encode to NormalizedIconV1 (`512×512 WebP ≤256 KiB`, with an
 * explicit `384×384` fallback step). JPEG is the fallback for browsers that
 * cannot encode WebP from a canvas at all — Safari on iOS answers a WebP
 * request with a PNG, and a photo-sized PNG rarely fits 256 KiB — with PNG
 * as the last resort. The server accepts WebP, PNG and JPEG.
 *
 * No image library: the crop dialog already decodes the file for preview,
 * so drawing that same bitmap to a canvas and calling `toBlob` is a few
 * lines. A separate library would re-decode the file in a worker for no
 * additional guarantee — the server re-inspects the bytes anyway.
 *
 * Browser-only parts sit behind `IconPipelineDeps` so the ladder order,
 * size selection, and failure behavior are unit-testable with fake
 * canvases. Real-browser behavior (`createImageBitmap`, EXIF orientation,
 * WebP encoding) is covered by one Playwright/manual acceptance pass,
 * not jsdom.
 */

import { clampSquare, type ImageBounds, type SquareCrop } from "./cropGeometry";

export const NORMALIZED_ICON_MAX_BYTES = 256 * 1024;
export const ICON_OUTPUT_SIZES = [512, 384] as const;
/** Decode guard: larger sources risk tab-killing bitmaps for a 512px icon. */
export const MAX_CROP_SOURCE_BYTES = 20 * 1024 * 1024;
const WEBP_QUALITIES = [0.9, 0.82, 0.72, 0.62] as const;
/** The fallback ladder for browsers whose canvas cannot encode WebP. */
const JPEG_QUALITIES = [0.9, 0.82, 0.72, 0.62] as const;

export type IconProcessErrorCode =
  | "decode_failed"
  | "encode_failed"
  | "icon_too_large";

export class IconProcessError extends Error {
  constructor(
    public code: IconProcessErrorCode,
    message: string,
  ) {
    super(message);
  }
}

/** Cropped by the dialog → normalized by the encoder. Other types keep the
 *  previous behavior (GIF passes through untouched in Personal only). */
export function isCropTargetType(mime: string): boolean {
  return mime === "image/png" || mime === "image/jpeg" || mime === "image/webp" || mime === "image/svg+xml";
}

/** Minimal canvas surface the encoder needs (real or fake). */
export type IconCanvas = {
  width: number;
  height: number;
  getContext(kind: "2d"): {
    drawImage(
      image: unknown,
      sx: number,
      sy: number,
      sw: number,
      sh: number,
      dx: number,
      dy: number,
      dw: number,
      dh: number,
    ): void;
    /** Real 2D contexts have these; the JPEG fallback paints white first
     *  because JPEG has no alpha channel. */
    fillRect?: (x: number, y: number, width: number, height: number) => void;
    fillStyle?: unknown;
  } | null;
  toBlob(
    callback: (blob: Blob | null) => void,
    type?: string,
    quality?: number,
  ): void;
};

export type DecodedIconImage = {
  /** `ImageBitmap` (fast path) or `HTMLImageElement` (fallback). */
  image: unknown;
  width: number;
  height: number;
  /** Revokes the object URL / closes the bitmap. Always call it. */
  cleanup: () => void;
};

export type IconPipelineDeps = {
  createImageBitmap?: (
    file: File,
    options?: { imageOrientation?: string },
  ) => Promise<{ width: number; height: number; close?: () => void }>;
  imageConstructor?: new () => HTMLImageElement;
  createObjectURL?: (file: File) => string;
  revokeObjectURL?: (url: string) => void;
  createCanvas?: (width: number, height: number) => IconCanvas;
};

function defaultCanvas(width: number, height: number): IconCanvas {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  return canvas as unknown as IconCanvas;
}

/**
 * Decode for preview + encode. Fast path is `createImageBitmap` with EXIF
 * orientation applied; the fallback is an `<img>` over an object URL.
 * The caller owns `cleanup` in all outcomes after resolve.
 */
export async function decodeIconImage(
  file: File,
  deps: IconPipelineDeps = {},
): Promise<DecodedIconImage> {
  const createBitmap =
    deps.createImageBitmap ??
    (globalThis as unknown as {
      createImageBitmap?: IconPipelineDeps["createImageBitmap"];
    }).createImageBitmap;
  if (createBitmap) {
    try {
      const bitmap = await createBitmap(file, {
        imageOrientation: "from-image",
      });
      let cleaned = false;
      return {
        image: bitmap,
        width: bitmap.width,
        height: bitmap.height,
        cleanup: () => {
          if (!cleaned) {
            cleaned = true;
            bitmap.close?.();
          }
        },
      };
    } catch {
      // Fall through to the <img> path below.
    }
  }
  const ImageCtor =
    deps.imageConstructor ?? (globalThis as unknown as { Image: new () => HTMLImageElement }).Image;
  if (!ImageCtor) {
    throw new IconProcessError(
      "decode_failed",
      "This browser cannot decode the picture.",
    );
  }
  const createURL = deps.createObjectURL ?? URL.createObjectURL.bind(URL);
  const revokeURL = deps.revokeObjectURL ?? URL.revokeObjectURL.bind(URL);
  const url = createURL(file);
  try {
    const element = await new Promise<HTMLImageElement>((resolve, reject) => {
      const img = new ImageCtor();
      img.onload = () => resolve(img);
      img.onerror = () =>
        reject(
          new IconProcessError(
            "decode_failed",
            "That file could not be read as a picture.",
          ),
        );
      img.src = url;
    });
    return {
      image: element,
      width: element.naturalWidth,
      height: element.naturalHeight,
      cleanup: () => revokeURL(url),
    };
  } catch (error) {
    revokeURL(url);
    throw error;
  }
}

function toBlobAsync(
  canvas: IconCanvas,
  type: string,
  quality?: number,
): Promise<Blob | null> {
  return new Promise((resolve) => {
    try {
      canvas.toBlob((blob) => resolve(blob), type, quality);
    } catch {
      resolve(null);
    }
  });
}

function toOutputFile(blob: Blob, extension: "webp" | "png" | "jpg"): File {
  return new File([blob], `icon.${extension}`, {
    type:
      extension === "webp"
        ? "image/webp"
        : extension === "jpg"
          ? "image/jpeg"
          : "image/png",
    lastModified: Date.now(),
  });
}

/**
 * Draw the square crop scaled to `outSize` and encode down the quality
 * ladder until the byte budget is met.
 *
 * WebP is tried first at every quality. When the browser cannot produce WebP
 * at all (its `toBlob` answers with a different type, as Safari on iOS does
 * with PNG), the same crop is re-drawn over white and tried as JPEG before
 * the PNG fallback — a 512px PNG of a photo is far smaller as a JPEG, which
 * is what makes an iPhone upload fit at all. 512 is tried first in every
 * format, then 384. Throws `icon_too_large` only when nothing in the ladder
 * fits, and `encode_failed` when the canvas itself is unusable — never
 * returns the unprocessed original.
 */
export async function encodeIconFromCrop(
  decoded: { image: unknown; width: number; height: number },
  crop: SquareCrop,
  deps: IconPipelineDeps = {},
): Promise<File> {
  const createCanvas = deps.createCanvas ?? defaultCanvas;
  const bounds: ImageBounds = { width: decoded.width, height: decoded.height };
  const rect = clampSquare(crop, bounds);
  for (const outSize of ICON_OUTPUT_SIZES) {
    const canvas = createCanvas(outSize, outSize);
    const context = canvas.getContext("2d");
    if (!context) continue;
    const drawCrop = () =>
      context.drawImage(
        decoded.image,
        rect.x,
        rect.y,
        rect.size,
        rect.size,
        0,
        0,
        outSize,
        outSize,
      );
    try {
      drawCrop();
    } catch {
      continue;
    }

    let webpProduced = false;
    for (const quality of WEBP_QUALITIES) {
      const blob = await toBlobAsync(canvas, "image/webp", quality);
      if (blob?.type !== "image/webp") {
        // A non-null blob of another type is the browser saying it cannot
        // encode WebP; asking the remaining qualities changes nothing.
        if (blob) break;
        continue;
      }
      webpProduced = true;
      if (blob.size > 0 && blob.size <= NORMALIZED_ICON_MAX_BYTES) {
        return toOutputFile(blob, "webp");
      }
    }

    if (!webpProduced) {
      // JPEG has no alpha: paint the canvas white and draw the crop again so
      // transparent pixels become white instead of black. Fake canvases in
      // tests may omit fillRect; real ones always have it.
      let jpegReady = typeof context.fillRect === "function";
      if (jpegReady) {
        try {
          context.fillStyle = "#ffffff";
          context.fillRect!(0, 0, outSize, outSize);
          drawCrop();
        } catch {
          jpegReady = false;
        }
      }
      if (jpegReady) {
        for (const quality of JPEG_QUALITIES) {
          const blob = await toBlobAsync(canvas, "image/jpeg", quality);
          if (
            blob?.type === "image/jpeg" &&
            blob.size > 0 &&
            blob.size <= NORMALIZED_ICON_MAX_BYTES
          ) {
            return toOutputFile(blob, "jpg");
          }
        }
      }
    }

    // Same crop as PNG: the last fallback for browsers without WebP/JPEG
    // encoding (and for crops neither format can shrink enough at this size).
    const png = await toBlobAsync(canvas, "image/png");
    if (png?.type === "image/png" && png.size > 0 && png.size <= NORMALIZED_ICON_MAX_BYTES) {
      return toOutputFile(png, "png");
    }
  }
  throw new IconProcessError(
    "icon_too_large",
    "That picture stays too big even after shrinking. Try a simpler image.",
  );
}
