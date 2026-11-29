/**
 * Opening an App is one rule: a semantic anchor into a new tab.
 */
import { describe, expect, it } from "vitest";

import {
  APP_LINK_REL,
  APP_LINK_TARGET,
  appLinkProps,
  instanceOpenRoute,
  personalAppOpenUrl,
  routeAfterAdd,
} from "@/components/personal-apps/openApp";

describe("appLinkProps", () => {
  it("routes owner native Surfaces through the PWA, retaining ordinary app URLs", () => {
    const app = { role: "owner", instance_id: "pixel", app_url: "https://app.example/", surface_kind: "pixel_stream" } as const;
    expect(personalAppOpenUrl(app as never)).toBe("/?c=instance%3Apixel");
    expect(personalAppOpenUrl({ ...app, role: "viewer" } as never)).toBe(app.app_url);
    expect(personalAppOpenUrl({ ...app, surface_kind: undefined } as never)).toBe(app.app_url);
  });
  it("keeps the saved Instance compatibility route", () => {
    expect(instanceOpenRoute("cinst_01M2Q7RYR6XGMXC4NZ1NATTV9R")).toBe(
      "/?c=instance%3Acinst_01M2Q7RYR6XGMXC4NZ1NATTV9R",
    );
  });

  it("opens in a new tab with opener protection, and keeps the referrer", () => {
    expect(appLinkProps("https://cinst-1.app.ato.run/")).toEqual({
      href: "https://cinst-1.app.ato.run/",
      target: "_blank",
      rel: "noopener",
    });
    expect(APP_LINK_TARGET).toBe("_blank");
    // `noreferrer` is deliberately absent, not forgotten.
    expect(APP_LINK_REL).toBe("noopener");
    expect(APP_LINK_REL).not.toMatch(/noreferrer/);
  });
});

describe("routeAfterAdd", () => {
  it("shows saved-app details after Add without embedding or implicitly launching", () => {
    expect(routeAfterAdd("cinst_1")).toBe("/discover?detail=instance%3Acinst_1&tab=app");
  });
});
