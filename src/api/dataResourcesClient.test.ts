import { afterEach, describe, expect, it, vi } from "vitest";
import {
  createOwnedResource,
  listOwnedResources,
  dataResourcesClient,
} from "./dataResourcesClient";
vi.mock("../app/connection", () => ({
  accountApiBase: () => "https://api.test",
  withConnectionAuth: (init: RequestInit) => init,
}));
afterEach(() => vi.unstubAllGlobals());
describe("Data Resource HTTP contracts", () => {
  it("uses the canonical collection path and follows resource cursors", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(Response.json({ resource_id: "new" }))
      .mockResolvedValueOnce(
        Response.json({
          resources: [{ resource_id: "first" }],
          next_cursor: "first",
        }),
      )
      .mockResolvedValueOnce(
        Response.json({
          resources: [{ resource_id: "second" }],
          next_cursor: null,
        }),
      );
    vi.stubGlobal("fetch", fetchMock);
    await createOwnedResource("Name");
    expect(fetchMock.mock.calls[0][0]).toBe(
      "https://api.test/v1/data-resources",
    );
    expect((await listOwnedResources()).map((r) => r.resource_id)).toEqual([
      "first",
      "second",
    ]);
    expect(fetchMock.mock.calls[1][0]).toBe(
      "https://api.test/v1/data-resources?internal=false",
    );
    expect(fetchMock.mock.calls[2][0]).toContain("&after=first");
  });
  it("continues even when a candidate page contains no authorized results", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        Response.json({
          schema_id: "schema",
          resources: [],
          next_cursor: "skipped",
        }),
      )
      .mockResolvedValueOnce(
        Response.json({
          schema_id: "schema",
          resources: [{ resource_id: "allowed" }],
          next_cursor: null,
        }),
      );
    vi.stubGlobal("fetch", fetchMock);
    expect(
      (await dataResourcesClient.candidates("instance", "notes", "read"))
        .resources,
    ).toEqual([{ resource_id: "allowed" }]);
    expect(fetchMock.mock.calls[1][0]).toContain("&after=skipped");
  });
  it("rejects a schema change between candidate pages", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValueOnce(
          Response.json({
            schema_id: "old",
            resources: [],
            next_cursor: "page",
          }),
        )
        .mockResolvedValueOnce(
          Response.json({ schema_id: "new", resources: [], next_cursor: null }),
        ),
    );
    await expect(
      dataResourcesClient.candidates("instance", "notes", "read"),
    ).rejects.toMatchObject({ status: 409, code: "data_schema_changed" });
  });
});
