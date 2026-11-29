// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  definedPresetApps,
  presetApps,
  presetDiscoverApps,
} from "@/components/personal-apps/presetApps";
import {
  DISMISSED_PRESETS_STORAGE_KEY,
  readDismissedPresets,
} from "@/components/personal-apps/presetDismissal";

const ORIGIN = "https://playground.stg-app.ato.run";

describe("presetApps", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("hides the preset when the canonical host is not configured", () => {
    vi.stubEnv("VITE_PLAYGROUND_APP_ORIGIN", "");
    expect(presetApps()).toEqual([]);
  });

  it("refuses a malformed canonical host rather than linking to it", () => {
    vi.stubEnv("VITE_PLAYGROUND_APP_ORIGIN", "not-a-url");
    expect(presetApps()).toEqual([]);
  });

  it("shows exactly one removable preset pointing at the app host", () => {
    vi.stubEnv("VITE_PLAYGROUND_APP_ORIGIN", ORIGIN);
    const presets = presetApps();
    expect(presets).toHaveLength(1);
    expect(presets[0]).toMatchObject({
      // Product name is Plaza; the id stays `ato.playground` because it is the
      // tile's stable identity and still matches the route, the canonical host
      // and the API's reserved slug.
      id: "ato.playground",
      display_name: "Plaza",
      url: `${ORIGIN}/`,
      // Removable, but see `presetDismissal.ts`: this hides the tile, it does
      // not delete anything, because there is nothing per-user to delete.
      removable: true,
    });
    // Artwork is a public static file, so it must be servable without
    // credentials — it is passed as `listingIconUrl`, not the session-
    // authorized `imageUrl`.
    expect(presets[0].icon_url).toBe("/icons/plaza-icon.png");
    // The drawn icon stays as the fallback for a 404 rather than leaving a
    // broken image in the grid.
    expect(presets[0].icon_glyph).toBeTruthy();
    // Not an in-app route any more: Playground lives on its own host.
    expect(presets[0].url.startsWith("http")).toBe(true);
  });
});

describe("presetDiscoverApps", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("offers Plaza as an Open card, never an Add card", () => {
    vi.stubEnv("VITE_PLAYGROUND_APP_ORIGIN", ORIGIN);
    const [plaza] = presetDiscoverApps([]);
    // `added: true` routes the card to Open: nothing has been dismissed, so
    // the tile is already on the home screen and offering to "add" it would
    // propose something that has already happened.
    expect(plaza).toMatchObject({
      id: "ato.playground",
      preset: true,
      title: "Plaza",
      added: true,
      app_url: `${ORIGIN}/`,
    });
  });

  it("points the card at the canonical host, not an in-app route", () => {
    vi.stubEnv("VITE_PLAYGROUND_APP_ORIGIN", ORIGIN);
    expect(presetDiscoverApps()[0].app_url.startsWith("http")).toBe(true);
  });

  it("carries the same artwork as the My Apps tile", () => {
    vi.stubEnv("VITE_PLAYGROUND_APP_ORIGIN", ORIGIN);
    const [plaza] = presetDiscoverApps();
    expect(plaza.icon).toBe("/icons/plaza-icon.png");
    expect(plaza.thumbnail_url).toBe("/icons/plaza-icon.png");
  });

  // A Discover card that links nowhere is worse than no card.
  it("disappears from Discover when the host is unconfigured", () => {
    expect(presetDiscoverApps()).toEqual([]);
  });
});

describe("dismissal joins My Apps to Discover", () => {
  const stubFlags = () => {
    vi.stubEnv("VITE_PLAYGROUND_APP_ORIGIN", ORIGIN);
  };

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("takes a dismissed preset off My Apps", () => {
    stubFlags();
    expect(presetApps([])).toHaveLength(1);
    expect(presetApps(["ato.playground"])).toEqual([]);
  });

  // The half that makes removal safe to allow at all: Discover must still
  // KNOW about a preset it is no longer showing on the home screen, or the
  // promise "you can add it again" is false and the tile is gone for good.
  it("keeps a dismissed preset visible to Discover, offered as Add", () => {
    stubFlags();
    const [plaza] = presetDiscoverApps(["ato.playground"]);
    expect(plaza).toMatchObject({ id: "ato.playground", added: false });
  });

  it("goes back to Open once it is restored", () => {
    stubFlags();
    expect(presetDiscoverApps([])[0].added).toBe(true);
  });

  it("still defines the preset even while it is dismissed", () => {
    stubFlags();
    // `definedPresetApps` is the unfiltered source both views read from;
    // filtering at the source would make the Add path unreachable.
    expect(definedPresetApps()).toHaveLength(1);
  });

  it("keeps the fail-closed host gate ahead of dismissal", () => {
    // Host unconfigured: no tile and no card, dismissed or not.
    expect(presetApps([])).toEqual([]);
    expect(presetDiscoverApps([])).toEqual([]);
  });

  it("reads the dismissed list from storage when none is passed", () => {
    stubFlags();
    window.localStorage.setItem(
      DISMISSED_PRESETS_STORAGE_KEY,
      JSON.stringify(["ato.playground"]),
    );
    expect(readDismissedPresets()).toEqual(["ato.playground"]);
    expect(presetApps()).toEqual([]);
    expect(presetDiscoverApps()[0].added).toBe(false);
    window.localStorage.clear();
  });
});
