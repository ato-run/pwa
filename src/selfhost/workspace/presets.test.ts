import { afterEach, describe, expect, it, vi } from "vitest";
import {
  EMPTY_WORKSPACE_PRESETS,
  loadWorkspacePresets,
  parseWorkspacePresets,
} from "./presets";
import { SELFHOST_INFO_PATH } from "../infoClient";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("the installation's workspace presets", () => {
  it("reads the Ato Mail Instance from workspace.presets.mail", () => {
    expect(
      parseWorkspacePresets({
        workspace: { presets: { mail: "cinst_mail" } },
      }),
    ).toEqual({ mail: "cinst_mail" });
  });

  it("means 'not configured' for anything that is not an Instance id", () => {
    for (const payload of [
      null,
      undefined,
      [],
      {},
      { workspace: null },
      { workspace: { presets: null } },
      { workspace: { presets: { mail: "" } } },
      { workspace: { presets: { mail: "   " } } },
      { workspace: { presets: { mail: 42 } } },
      { workspace: { presets: { mail: { id: "cinst_mail" } } } },
      { library: { add_sources: [] } },
    ]) {
      expect(parseWorkspacePresets(payload)).toEqual(EMPTY_WORKSPACE_PRESETS);
    }
  });

  it("reads the host's answer through the info route", async () => {
    const fetcher = vi.fn(async () =>
      Response.json({ workspace: { presets: { mail: "cinst_mail" } } }),
    );
    vi.stubGlobal("fetch", fetcher);
    await expect(loadWorkspacePresets()).resolves.toEqual({ mail: "cinst_mail" });
    expect(fetcher).toHaveBeenCalledWith(SELFHOST_INFO_PATH, {
      credentials: "same-origin",
      cache: "no-store",
      signal: undefined,
    });
  });

  it("is 'not configured' when the host does not answer", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(null, { status: 404 })),
    );
    await expect(loadWorkspacePresets()).resolves.toEqual(
      EMPTY_WORKSPACE_PRESETS,
    );
  });

  it("is 'not configured' when the request fails", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new TypeError("network down");
      }),
    );
    await expect(loadWorkspacePresets()).resolves.toEqual(
      EMPTY_WORKSPACE_PRESETS,
    );
  });
});
