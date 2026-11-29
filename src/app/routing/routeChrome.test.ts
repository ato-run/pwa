import { describe, it, expect } from "vitest";
import { isGalleryVariantRoute, isMainBleedRoute } from "./routeChrome";

describe("isGalleryVariantRoute", () => {
  it.each([
    "/",
    "/runners",
    "/settings",
    "/settings/account",
    "/desktop",
    "/a/pocketllm",
  ])("%s uses the gallery chrome", (route) => {
    expect(isGalleryVariantRoute(route)).toBe(true);
  });

  // Retired routes no longer resolve to the gallery chrome.
  it.each([
    "/search",
    "/apps",
    "/apps/discover",
    "/activity",
    "/github.com/o/r",
    "/codeberg.org/o/r",
  ])("%s no longer uses the gallery chrome", (route) => {
    expect(isGalleryVariantRoute(route)).toBe(false);
  });

  it("unknown routes use the workspace chrome", () => {
    expect(isGalleryVariantRoute("/nope")).toBe(false);
  });
});

describe("isMainBleedRoute", () => {
  it.each(["/", "/desktop", "/a/pocketllm"])("%s is full-bleed", (route) => {
    expect(isMainBleedRoute(route)).toBe(true);
  });

  it.each(["/settings", "/runners", "/search", "/apps", "/activity"])(
    "%s is not full-bleed by route alone",
    (route) => {
      expect(isMainBleedRoute(route)).toBe(false);
    },
  );
});
