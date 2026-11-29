import { describe, it, expect, vi } from "vitest";

import {
  NORMALIZED_ICON_MAX_BYTES,
  encodeIconFromCrop,
  isCropTargetType,
  type IconCanvas,
} from "./iconPipeline";

/** Fake canvas that returns canned blobs to steer the quality ladder. */
function fakeCanvasJourney(sizes: (number | null)[]): {
  canvas: IconCanvas;
  calls: { type?: string; quality?: number }[];
} {
  const calls: { type?: string; quality?: number }[] = [];
  let step = 0;
  const canvas: IconCanvas = {
    width: 512,
    height: 512,
    getContext: () => ({
      drawImage: () => {},
    }),
    toBlob: (callback, type, quality) => {
      calls.push({ type, quality });
      const size = sizes[Math.min(step, sizes.length - 1)];
      step += 1;
      if (size === null) {
        callback(null);
        return;
      }
      callback(new Blob([new Uint8Array(size)], { type: type ?? "" }));
    },
  };
  return { canvas, calls };
}

const decoded = { image: { fake: true }, width: 800, height: 600 };
const crop = { x: 100, y: 0, size: 600 };

describe("isCropTargetType", () => {
  it("crops png/jpeg/webp and leaves gif (legacy) alone", () => {
    expect(isCropTargetType("image/png")).toBe(true);
    expect(isCropTargetType("image/jpeg")).toBe(true);
    expect(isCropTargetType("image/webp")).toBe(true);
    expect(isCropTargetType("image/gif")).toBe(false);
    expect(isCropTargetType("image/svg+xml")).toBe(true);
    expect(isCropTargetType("")).toBe(false);
  });
});

describe("encodeIconFromCrop", () => {
  it("does not mislabel a browser's PNG fallback as WebP", async () => {
    const { canvas } = fakeCanvasJourney([500]);
    canvas.toBlob = (callback) => callback(new Blob([new Uint8Array(500)], { type: "image/png" }));
    const file = await encodeIconFromCrop(decoded, crop, { createCanvas: () => canvas });
    expect(file.type).toBe("image/png");
    expect(file.name).toBe("icon.png");
  });
  it("takes the first ladder rung that fits and names it icon.webp", async () => {
    // q0.9 too big, q0.82 fits.
    const { canvas, calls } = fakeCanvasJourney([
      NORMALIZED_ICON_MAX_BYTES + 1,
      1000,
    ]);
    const file = await encodeIconFromCrop(decoded, crop, {
      createCanvas: () => canvas,
    });
    expect(file.name).toBe("icon.webp");
    expect(file.type).toBe("image/webp");
    expect(calls).toEqual([
      { type: "image/webp", quality: 0.9 },
      { type: "image/webp", quality: 0.82 },
    ]);
  });

  it("steps down to 384px when nothing fits at 512", async () => {
    const created: number[] = [];
    const calls: { type?: string; quality?: number }[] = [];
    // 512: webp x4 too big, png too big. 384: webp q0.9 fits.
    const sizes = [
      NORMALIZED_ICON_MAX_BYTES + 1,
      NORMALIZED_ICON_MAX_BYTES + 1,
      NORMALIZED_ICON_MAX_BYTES + 1,
      NORMALIZED_ICON_MAX_BYTES + 1,
      NORMALIZED_ICON_MAX_BYTES + 1,
      2000,
    ];
    let step = 0;
    const journey = {
      width: 512,
      height: 512,
      getContext: () => ({ drawImage: () => {} }),
      toBlob: (
        callback: (blob: Blob | null) => void,
        type?: string,
        quality?: number,
      ) => {
        calls.push({ type, quality });
        const size = sizes[step];
        step += 1;
        callback(new Blob([new Uint8Array(size)], { type: type ?? "" }));
      },
    } as IconCanvas;
    const file = await encodeIconFromCrop(decoded, crop, {
      createCanvas: (w) => {
        created.push(w);
        return journey;
      },
    });
    expect(created).toEqual([512, 384]);
    expect(file.name).toBe("icon.webp");
  });

  it("falls back to PNG when the canvas can encode neither WebP nor JPEG", async () => {
    // The old WebP/PNG-only contract: a browser whose encoder produces
    // neither format still gets the PNG fallback, not an error.
    const seen: string[] = [];
    const journey = {
      width: 512,
      height: 512,
      getContext: () => ({
        drawImage: () => {},
        fillStyle: "",
        fillRect: () => {},
      }),
      toBlob: (callback: (blob: Blob | null) => void, type?: string) => {
        seen.push(type ?? "");
        if (type === "image/webp" || type === "image/jpeg") {
          callback(null);
          return;
        }
        callback(new Blob([new Uint8Array(1500)], { type: "image/png" }));
      },
    } as IconCanvas;
    const file = await encodeIconFromCrop(decoded, crop, {
      createCanvas: () => journey,
    });
    expect(file.name).toBe("icon.png");
    expect(file.type).toBe("image/png");
    expect(seen.filter((type) => type === "image/jpeg")).toHaveLength(4);
  });

  it("uses JPEG when the canvas ignores WebP, as Safari on iOS does", async () => {
    // Safari's toBlob answers a WebP request with a PNG (or null); a
    // photo-sized 512px PNG misses the 256 KiB budget, a JPEG does not.
    const calls: { type?: string; quality?: number }[] = [];
    const fills: number[][] = [];
    const journey: IconCanvas = {
      width: 512,
      height: 512,
      getContext: () => ({
        drawImage: () => {},
        fillStyle: "",
        fillRect: (...args: number[]) => {
          fills.push(args);
        },
      }),
      toBlob: (callback, type, quality) => {
        calls.push({ type, quality });
        if (type === "image/webp") {
          callback(new Blob([new Uint8Array(600 * 1024)], { type: "image/png" }));
          return;
        }
        if (type === "image/jpeg") {
          callback(new Blob([new Uint8Array(180 * 1024)], { type: "image/jpeg" }));
          return;
        }
        callback(new Blob([new Uint8Array(400 * 1024)], { type: "image/png" }));
      },
    };
    const file = await encodeIconFromCrop(decoded, crop, {
      createCanvas: () => journey,
    });
    expect(file.name).toBe("icon.jpg");
    expect(file.type).toBe("image/jpeg");
    expect(file.size).toBeLessThanOrEqual(NORMALIZED_ICON_MAX_BYTES);
    // WebP was tried first and abandoned the moment the browser said it could
    // not encode it; JPEG came next, and the 512px crop was painted white
    // before it (JPEG has no alpha channel).
    expect(calls.map((call) => call.type)).toEqual(["image/webp", "image/jpeg"]);
    expect(fills).toEqual([[0, 0, 512, 512]]);
  });

  it("steps a WebP-less browser down to 384px before giving up", async () => {
    const created: number[] = [];
    const journey: IconCanvas = {
      width: 512,
      height: 512,
      getContext: () => ({
        drawImage: () => {},
        fillStyle: "",
        fillRect: () => {},
      }),
      toBlob: (callback, type) => {
        if (type === "image/webp") {
          callback(new Blob([new Uint8Array(700 * 1024)], { type: "image/png" }));
          return;
        }
        if (type === "image/jpeg") {
          // Nothing fits at 512; the 384px crop does.
          callback(
            new Blob([new Uint8Array(created.length === 1 ? 300 * 1024 : 150 * 1024)], {
              type: "image/jpeg",
            }),
          );
          return;
        }
        callback(new Blob([new Uint8Array(500 * 1024)], { type: "image/png" }));
      },
    };
    const file = await encodeIconFromCrop(decoded, crop, {
      createCanvas: (width) => {
        created.push(width);
        return journey;
      },
    });
    expect(created).toEqual([512, 384]);
    expect(file.name).toBe("icon.jpg");
    expect(file.size).toBeLessThanOrEqual(NORMALIZED_ICON_MAX_BYTES);
  });

  it("throws instead of returning the unprocessed original", async () => {
    const journey = {
      width: 512,
      height: 512,
      getContext: () => ({ drawImage: () => {} }),
      toBlob: (callback: (blob: Blob | null) => void, type?: string) => {
        callback(
          new Blob([new Uint8Array(NORMALIZED_ICON_MAX_BYTES + 1)], {
            type: type ?? "",
          }),
        );
      },
    } as IconCanvas;
    await expect(
      encodeIconFromCrop(decoded, crop, { createCanvas: () => journey }),
    ).rejects.toThrow(/too big/);
  });

  it("clamps an out-of-range crop before drawing", async () => {
    const drawn: number[][] = [];
    const journey = {
      getContext: () => ({
        drawImage: (...args: number[]) => {
          drawn.push(args.slice(1) as number[]);
        },
      }),
      toBlob: (callback: (blob: Blob | null) => void, type?: string) => {
        callback(new Blob([new Uint8Array(100)], { type: type ?? "" }));
      },
    } as unknown as IconCanvas;
    await encodeIconFromCrop(
      decoded,
      { x: -5000, y: -5000, size: 50 },
      { createCanvas: () => journey },
    );
    // Clamped to a 64px square at the origin (minimum side).
    expect(drawn[0]?.slice(0, 3)).toEqual([0, 0, 64]);
  });

  it("treats an unusable canvas as an encode failure, not a silent pass", async () => {
    const broken = {
      getContext: () => null,
      toBlob: (callback: (blob: Blob | null) => void) => callback(null),
    } as unknown as IconCanvas;
    await expect(
      encodeIconFromCrop(decoded, crop, { createCanvas: () => broken }),
    ).rejects.toThrow();
    expect(vi.fn()).toHaveBeenCalledTimes(0);
  });
});
