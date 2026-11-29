import { describe, it, expect } from "vitest";

import {
  centerSquare,
  clampSquare,
  minCropSide,
  panSquare,
  zoomSquare,
} from "./cropGeometry";

describe("centerSquare", () => {
  it("takes the largest centered square", () => {
    expect(centerSquare({ width: 800, height: 600 })).toEqual({
      x: 100,
      y: 0,
      size: 600,
    });
    expect(centerSquare({ width: 400, height: 900 })).toEqual({
      x: 0,
      y: 250,
      size: 400,
    });
    expect(centerSquare({ width: 512, height: 512 })).toEqual({
      x: 0,
      y: 0,
      size: 512,
    });
  });
});

describe("clampSquare", () => {
  const bounds = { width: 800, height: 600 };

  it("pulls an escaped rect back inside", () => {
    expect(clampSquare({ x: -50, y: -20, size: 600 }, bounds)).toEqual({
      x: 0,
      y: 0,
      size: 600,
    });
    expect(clampSquare({ x: 700, y: 500, size: 600 }, bounds)).toEqual({
      x: 200,
      y: 0,
      size: 600,
    });
  });

  it("bounds the size between the minimum and the short side", () => {
    expect(minCropSide(bounds)).toBe(64);
    expect(clampSquare({ x: 0, y: 0, size: 10 }, bounds).size).toBe(64);
    expect(clampSquare({ x: 0, y: 0, size: 2000 }, bounds).size).toBe(600);
    // Tiny images can still select everything they have.
    expect(minCropSide({ width: 48, height: 30 })).toBe(30);
  });
});

describe("panSquare / zoomSquare", () => {
  const bounds = { width: 800, height: 600 };
  const start = { x: 100, y: 0, size: 600 };

  it("moves and stops at the edges", () => {
    expect(panSquare(start, bounds, 50, 30)).toEqual({
      x: 150,
      y: 0,
      size: 600,
    });
    expect(panSquare(start, bounds, 5000, 5000)).toEqual({
      x: 200,
      y: 0,
      size: 600,
    });
    expect(panSquare(start, bounds, -5000, -5000)).toEqual({
      x: 0,
      y: 0,
      size: 600,
    });
  });

  it("zooms around the center and clamps", () => {
    const zoomed = zoomSquare(start, bounds, 300);
    expect(zoomed.size).toBe(300);
    expect(zoomed.x).toBe(250);
    // Beyond the short side or below the minimum it clamps, not breaks.
    expect(zoomSquare(start, bounds, 5000).size).toBe(600);
    expect(zoomSquare(start, bounds, 1).size).toBe(64);
  });
});
