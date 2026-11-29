import { describe, expect, it } from "vitest";

// The self-hosted page frames its Apps in workspace tabs. The page's own CSP
// must allow https frames (the server's header narrows them to this
// installation's App hosts); without frame-src, default-src 'self' refuses
// every App frame and the tab shows the browser's blocked page.
const html = Object.values(
  import.meta.glob("../../selfhost/index.html", {
    query: "?raw",
    import: "default",
    eager: true,
  }) as Record<string, string>,
)[0] ?? "";
const csp =
  /<meta http-equiv="Content-Security-Policy" content="([^"]+)">/.exec(html)?.[1] ?? "";
const directive = (name: string) =>
  csp
    .split(";")
    .map((part) => part.trim())
    .find((part) => part === name || part.startsWith(name + " "));

describe("the self-hosted page's CSP", () => {
  it("allows https frames for the workspace's App tabs", () => {
    expect(directive("frame-src")).toBe("frame-src 'self' https:");
  });

  it("keeps everything else same-origin", () => {
    expect(directive("default-src")).toBe("default-src 'self'");
    expect(directive("form-action")).toBe("form-action 'self'");
    expect(directive("object-src")).toBe("object-src 'none'");
  });
});
