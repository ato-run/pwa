import { describe, expect, it } from "vitest";
import {
  enabledCapabilities,
  permissionDelta,
  permissionLevels,
  mcpLevelLabel,
} from "./permissionModel";
import type { McpPermission } from "../../api/mcpPermissionsClient";
const app: McpPermission = {
  instance_id: "notes",
  title: "Notes",
  access_level: "write",
  version: 1,
  catalog_ref: "c",
  schema_id: "s",
  saved_data_supported: true,
  operations_supported: true,
  operations: [
    {
      id: "search",
      title: "Search",
      description: "Find notes",
      state_access: "read",
    },
    {
      id: "delete",
      title: "Delete notes",
      description: "Remove notes",
      state_access: "read_write",
    },
  ],
};
describe("shared permission capability contract", () => {
  it("keeps the existing nonstandard read/write/full meaning", () => {
    expect(enabledCapabilities(app, "no")).toEqual([]);
    expect(enabledCapabilities(app, "read").map((i) => i.id)).toEqual([
      "saved-data",
    ]);
    expect(enabledCapabilities(app, "write").map((i) => i.id)).toEqual([
      "saved-data",
      "operation:delete",
    ]);
    expect(enabledCapabilities(app, "full").map((i) => i.id)).toEqual([
      "saved-data",
      "operation:search",
      "operation:delete",
    ]);
  });
  it("shows only explicit Assets support without inventing saved data or operations", () => {
    const native = {
      ...app,
      assets_supported: true,
      saved_data_supported: false,
      operations_supported: false,
    };
    expect(enabledCapabilities(native, "no")).toEqual([]);
    expect(enabledCapabilities(native, "read").map((c) => c.id)).toEqual([
      "assets-read",
    ]);
    for (const level of ["write", "full"] as const)
      expect(enabledCapabilities(native, level).map((c) => c.id)).toEqual([
        "assets-read",
        "assets-write",
      ]);
    expect(
      permissionDelta({ ...native, access_level: "read" }, "write").added.map(
        (c) => c.id,
      ),
    ).toEqual(["assets-write"]);
    expect(
      enabledCapabilities({ ...native, assets_supported: undefined }, "full"),
    ).toEqual([]);
    expect(
      enabledCapabilities({ ...native, assets_supported: false }, "full"),
    ).toEqual([]);
    expect(
      permissionLevels(native).find((l) => l.value === "read")?.title,
    ).toBe("Read files");
    expect(
      permissionLevels(native).find((l) => l.value === "full")?.title,
    ).toBe("All available access");
    expect(mcpLevelLabel("full", native)).toBe("All available access");
    expect(mcpLevelLabel("full", app)).toBe("All operations");
  });
  it("shows what a higher level adds and what a downgrade removes", () => {
    expect(permissionDelta(app, "full").added.map((i) => i.title)).toEqual([
      "Search",
    ]);
    expect(permissionDelta(app, "read").removed.map((i) => i.title)).toEqual([
      "Delete notes",
    ]);
  });
  it("never claims operations are enabled for an unsupported app", () => {
    expect(
      enabledCapabilities({ ...app, operations_supported: false }, "full").map(
        (i) => i.id,
      ),
    ).toEqual(["saved-data"]);
    expect(
      enabledCapabilities(
        { ...app, operations_supported: false, saved_data_supported: false },
        "full",
      ),
    ).toEqual([]);
  });
});
