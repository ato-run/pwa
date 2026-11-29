/**
 * Boundary guard: `src/playground/` is a link, not an implementation.
 *
 * The Plaza implementation lives in `apps/plaza`. The PWA may only resolve
 * the canonical-host link from this directory — if any implementation
 * module reappears here, the extraction has regressed.
 */
import { describe, expect, it } from "vitest";

import { playgroundCanonicalUrl } from "./playgroundLocation";

/** Every implementation module the extraction moved to `apps/plaza`. */
const MOVED_MODULES = [
  "./PlaygroundPage",
  "./playgroundClient",
  "./PlaygroundRoomClient",
  "./playgroundRunnerAdapter",
  "./playgroundStore",
  "./presenceStore",
  "./types",
  "./world/world",
] as const;

describe("playground boundary", () => {
  it("exposes only the canonical-host link", () => {
    expect(playgroundCanonicalUrl).toBeTypeOf("function");
  });

  it.each(MOVED_MODULES)("has no implementation module %s", async (path) => {
    await expect(import(/* @vite-ignore */ path)).rejects.toThrow();
  });
});
