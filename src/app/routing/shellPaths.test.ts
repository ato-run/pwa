import { describe, expect, it } from "vitest";
import { isAppShellPath } from "./shellPaths";

describe("isAppShellPath", () => {
  it("serves the Workspace inside the app shell", () => {
    expect(isAppShellPath("/workspace")).toBe(true);
    expect(isAppShellPath("/workspace/")).toBe(true);
  });

  it("serves the public Capsule Hub list in the app shell", () => {
    expect(isAppShellPath("/capsules")).toBe(true);
    expect(isAppShellPath("/capsules/")).toBe(true);
  });

  it("serves one public Capsule in the app shell", () => {
    expect(isAppShellPath("/capsules/koh0920/interop-static")).toBe(true);
    expect(isAppShellPath("/capsules/koh0920/interop-static/")).toBe(true);
  });

  it("keeps malformed Capsule Hub paths out of the shell", () => {
    expect(isAppShellPath("/capsules/a")).toBe(false);
    expect(isAppShellPath("/capsules/a/b/c")).toBe(false);
    expect(isAppShellPath("/capsules//b")).toBe(false);
    expect(isAppShellPath("/capsules/a/")).toBe(false);
    expect(isAppShellPath("/capsulesx")).toBe(false);
  });

  it("keeps unknown paths out of the shell", () => {
    expect(isAppShellPath("/workspace/unknown")).toBe(false);
    expect(isAppShellPath("/not-a-route")).toBe(false);
  });
});
