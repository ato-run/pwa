import { afterEach, describe, expect, it, vi } from "vitest";
import { listSelfhostSpaces } from "./spacesClient";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("self-hosted Spaces", () => {
  it("reads the person's Spaces from the host", async () => {
    const fetcher = vi.fn(async () =>
      Response.json([
        { organization_id: "org_acme", name: "Acme", slug: "acme", role: "member" },
        { organization_id: "org_beta", name: "Beta", slug: "beta", role: "admin" },
      ]),
    );
    vi.stubGlobal("fetch", fetcher);

    await expect(listSelfhostSpaces()).resolves.toEqual([
      { organization_id: "org_acme", name: "Acme", slug: "acme", role: "member" },
      { organization_id: "org_beta", name: "Beta", slug: "beta", role: "admin" },
    ]);
    expect(fetcher).toHaveBeenCalledWith("/v1/selfhost/spaces", {
      credentials: "same-origin",
      cache: "no-store",
      signal: undefined,
    });
  });

  it("is a host with no Spaces when the route is absent", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(null, { status: 404 })),
    );
    await expect(listSelfhostSpaces()).resolves.toEqual([]);
  });

  it("drops rows that are not a Space", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        Response.json([
          { organization_id: "", name: "Empty id", slug: "x", role: "member" },
          { organization_id: "org_acme", name: "Acme" },
          { organization_id: "org_beta", name: "Beta", slug: "beta", role: "member" },
        ]),
      ),
    );
    await expect(listSelfhostSpaces()).resolves.toEqual([
      { organization_id: "org_beta", name: "Beta", slug: "beta", role: "member" },
    ]);
  });

  it("reports a failed read so the caller can fall back", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(null, { status: 500 })),
    );
    await expect(listSelfhostSpaces()).rejects.toThrow(
      "selfhost_spaces_http_500",
    );
  });
});
