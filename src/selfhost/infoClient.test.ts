import { afterEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_LIBRARY_ADD_SOURCES } from "@/components/personal-apps/addAppSources";
import { loadLibraryAddSources, SELFHOST_INFO_PATH } from "./infoClient";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("the self-hosted Library's add sources", () => {
  it("reads the ways the host enabled, in its order", async () => {
    const fetcher = vi.fn(async () =>
      Response.json({
        library: {
          add_sources: [
            { kind: "import" },
            {
              kind: "link",
              id: "discover",
              label: "ato.run Discover",
              url: "https://ato.run/discover",
            },
          ],
        },
      }),
    );
    vi.stubGlobal("fetch", fetcher);

    await expect(loadLibraryAddSources()).resolves.toEqual([
      { kind: "import" },
      {
        kind: "link",
        id: "discover",
        label: "ato.run Discover",
        url: "https://ato.run/discover",
      },
    ]);
    expect(fetcher).toHaveBeenCalledWith(SELFHOST_INFO_PATH, {
      credentials: "same-origin",
      cache: "no-store",
      signal: undefined,
    });
  });

  it("is the installation's import when the API does not describe library", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({})));
    await expect(loadLibraryAddSources()).resolves.toEqual(
      DEFAULT_LIBRARY_ADD_SOURCES,
    );
  });

  it("is the installation's import when the route is absent", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(null, { status: 404 })),
    );
    await expect(loadLibraryAddSources()).resolves.toEqual(
      DEFAULT_LIBRARY_ADD_SOURCES,
    );
  });

  it("is the installation's import when the request fails", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new TypeError("network down");
      }),
    );
    await expect(loadLibraryAddSources()).resolves.toEqual(
      DEFAULT_LIBRARY_ADD_SOURCES,
    );
  });

  it("drops an unknown kind and a link that is not https", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        Response.json({
          library: {
            add_sources: [
              { kind: "capsule", url: "https://capsule.example.invalid/" },
              { kind: "link", id: "plain", label: "Plain", url: "http://plain.example.invalid/" },
              { kind: "link", id: "script", label: "Script", url: "javascript:alert(1)" },
              { kind: "link", id: "missing-label", url: "https://no-label.example.invalid/" },
              {
                kind: "link",
                id: "hub",
                label: "Capsule Hub",
                url: "https://hub.example.invalid/",
              },
            ],
          },
        }),
      ),
    );

    await expect(loadLibraryAddSources()).resolves.toEqual([
      {
        kind: "link",
        id: "hub",
        label: "Capsule Hub",
        url: "https://hub.example.invalid/",
      },
    ]);
  });

  it("keeps the installation's import when nothing the host sent is usable", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        Response.json({
          library: { add_sources: [{ kind: "capsule" }, { kind: "link" }] },
        }),
      ),
    );
    await expect(loadLibraryAddSources()).resolves.toEqual(
      DEFAULT_LIBRARY_ADD_SOURCES,
    );
  });
});
