import { describe, expect, it } from "vitest";

import {
  classifyEmbedByUrl,
  isAtoAppProxySessionUrl,
} from "./launchClient";

describe("isAtoAppProxySessionUrl", () => {
  it.each([
    "https://session.app.ato.run/",
    "https://session.app.ato.run/path?from=ato.run",
    "https://session.stg-app.ato.run/",
  ])("accepts a strict HTTPS app-proxy session URL: %s", (url) => {
    expect(isAtoAppProxySessionUrl(url)).toBe(true);
  });

  it.each([
    "https://ato.run/",
    "https://app.ato.run/",
    "https://stg-app.ato.run/",
    "https://a.b.app.ato.run/",
    "https://a.b.stg-app.ato.run/",
    "http://session.app.ato.run/",
    "https://session.app.ato.run:8443/",
    "https://session.app.ato.run.evil.example/",
    "https://runner.example.com/",
    "http://127.0.0.1:8421/",
    "http://localhost:8421/",
    "not a url",
  ])("rejects a non-session or non-HTTPS URL: %s", (url) => {
    expect(isAtoAppProxySessionUrl(url)).toBe(false);
  });
});

describe("classifyEmbedByUrl", () => {
  it("classifies the same production app URL independently of the ato.run shell host", () => {
    expect(classifyEmbedByUrl("https://session.app.ato.run/")).toBe(
      "sandboxed",
    );
  });

  it("keeps staging app-proxy sessions embeddable", () => {
    expect(classifyEmbedByUrl("https://session.stg-app.ato.run/")).toBe(
      "sandboxed",
    );
  });

  it("keeps Connected Runner and malformed URLs external-only", () => {
    expect(classifyEmbedByUrl("https://runner.example.com/")).toBe(
      "external_only",
    );
    expect(classifyEmbedByUrl("not a url")).toBe("external_only");
  });
});
