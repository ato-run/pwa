import { describe, expect, it } from "vitest";
import { coreRouteTitle, documentTitle } from "./documentTitle";

const hostedSignedOutTitle = "ato.run — Discover what’s open";

describe("document title", () => {
  it("keeps the hosted title on the hosted signed-out home", () => {
    // The hosted set claims "/" itself, so the core's signed-out-home rule is
    // never asked for the title it would otherwise produce.
    expect(documentTitle({
      route: "/",
      siteName: "ato.run",
      registered: hostedSignedOutTitle,
      signedOutHome: true,
    })).toBe(hostedSignedOutTitle);
  });

  it("names a distribution's signed-out home as the sign-in screen", () => {
    // The screen stands where "/" (or any gated route) would be, so the route
    // alone would call it Library.
    expect(documentTitle({ route: "/", siteName: "Ato", registered: undefined, signedOutHome: true }))
      .toBe("Sign in — Ato");
    expect(documentTitle({ route: "/runners", siteName: "Acme Cloud", registered: undefined, signedOutHome: true }))
      .toBe("Sign in — Acme Cloud");
  });

  it("names the route when the shell is shown", () => {
    expect(documentTitle({ route: "/", siteName: "Ato", registered: undefined, signedOutHome: false }))
      .toBe("Library — Ato");
    expect(documentTitle({ route: "/settings", siteName: "Ato", registered: undefined, signedOutHome: false }))
      .toBe("Settings — Ato");
    expect(coreRouteTitle("/sign-in", "Ato")).toBe("Sign in — Ato");
  });

  it("leaves a title the distribution deliberately withholds alone", () => {
    expect(documentTitle({ route: "/pair", siteName: "Ato", registered: null, signedOutHome: true }))
      .toBeNull();
    expect(documentTitle({ route: "/nowhere", siteName: "Ato", registered: undefined, signedOutHome: false }))
      .toBeNull();
  });
});
