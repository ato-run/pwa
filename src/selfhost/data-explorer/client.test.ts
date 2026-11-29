import { describe, expect, it } from "vitest";

import {
  explorerContentsQuery,
  explorerFoldersQuery,
  explorerSearchQuery,
  parseExplorerAppCandidate,
  parseExplorerContents,
  parseExplorerFolder,
  parseExplorerFolderDeletion,
  parseExplorerResourceApps,
  parseExplorerRoot,
  parseExplorerSearch,
  parseResourceDescription,
  parseResourceDetails,
  parseResourceSummary,
} from "./client";

const base = {
  resource_id: "dres_1",
  display_name: "Board",
  protocol_ref: "todo.board@1",
  owner_id: "x",
  access_epoch: 1,
  viewer_can: { read: true, manage: true, delete: false, export: false },
};

describe("the details owner", () => {
  it("is the viewer when the details say is_owner, whatever stores it", () => {
    const details = parseResourceDetails({ ...base, owner_kind: "instance", is_owner: 1 });
    expect(details?.owner.kind).toBe("personal");
  });

  it("is the team for an organization-owned Resource", () => {
    const details = parseResourceDetails({ ...base, owner_kind: "organization", is_owner: 0 });
    expect(details?.owner.kind).toBe("organization");
  });

  it("is another installation for a remote pointer", () => {
    const details = parseResourceDetails({
      ...base,
      owner_kind: "user",
      authority_kind: "relay",
      is_owner: 0,
    });
    expect(details?.owner.kind).toBe("remote");
  });

  it("is another person otherwise", () => {
    const details = parseResourceDetails({ ...base, owner_kind: "user", is_owner: 0 });
    expect(details?.owner.kind).toBe("user");
  });

  it("keeps an owner object the API sends", () => {
    const details = parseResourceDetails({
      ...base,
      owner_kind: "user",
      is_owner: 0,
      owner: { kind: "user", display_name: "Bob" },
    });
    expect(details?.owner).toEqual({ kind: "user", display_name: "Bob" });
  });
});

describe("the list's connected apps", () => {
  const summary = { resource_id: "dres_1", owner_kind: "user", owner_id: "u1" };

  it("keeps the apps the viewer can open, with their names", () => {
    const parsed = parseResourceSummary({
      ...summary,
      connected_apps: [
        { instance_id: "cinst_1", display_name: "Task Board" },
        { instance_id: "cinst_2", display_name: null },
      ],
    });
    expect(parsed?.connected_apps).toEqual([
      { instance_id: "cinst_1", display_name: "Task Board" },
      { instance_id: "cinst_2", display_name: null },
    ]);
  });

  it("answers an empty list when an older API does not send the field", () => {
    expect(parseResourceSummary({ ...summary })?.connected_apps).toEqual([]);
  });

  it("drops entries that do not name an app instance", () => {
    const parsed = parseResourceSummary({
      ...summary,
      connected_apps: [
        { instance_id: "cinst_1", display_name: "Task Board" },
        { display_name: "No instance" },
        { instance_id: 7, display_name: "Wrong type" },
        "junk",
        null,
      ],
    });
    expect(parsed?.connected_apps).toEqual([
      { instance_id: "cinst_1", display_name: "Task Board" },
    ]);
  });

  it("ignores a connected_apps value that is not a list", () => {
    expect(
      parseResourceSummary({ ...summary, connected_apps: "nope" })?.connected_apps,
    ).toEqual([]);
  });
});

describe("the details' connected apps", () => {
  it("come in the list's order: the App that writes and does more first", () => {
    const app = (id: string, name: string, access: string, operations: string[]) => ({
      binding_id: "b_" + id,
      instance_id: id,
      app_display_name: name,
      port_name: "tasks",
      scope: "user",
      max_access: access,
      scope_kind: operations.length ? "operations" : "document",
      operations,
    });
    const details = parseResourceDetails({
      ...base,
      connected_apps: [
        app("cinst_cal", "Aardvark Calendar", "read", ["todo_list_due_dates"]),
        app("cinst_board", "Task Board", "read_write", ["todo_create", "todo_list", "todo_move"]),
        app("cinst_view", "Viewer", "read", []),
      ],
    });
    expect(details?.connected_apps.map((entry) => entry.instance_id)).toEqual([
      "cinst_board",
      "cinst_cal",
      "cinst_view",
    ]);
  });
});
describe("the Explorer's roots", () => {
  it("keeps a root's scope, kind, name and whether the viewer manages it", () => {
    expect(
      parseExplorerRoot({
        scope: "organization:org_1",
        kind: "organization",
        name: "Acme",
        can_manage: true,
      }),
    ).toEqual({
      scope: "organization:org_1",
      kind: "organization",
      name: "Acme",
      can_manage: true,
    });
  });

  it("drops a root that does not name a scope", () => {
    expect(parseExplorerRoot({ kind: "user", name: "Me" })).toBeNull();
    expect(parseExplorerRoot({ scope: "", kind: "user" })).toBeNull();
    expect(parseExplorerRoot("junk")).toBeNull();
  });

  it("keeps an unnamed root drawable", () => {
    const root = parseExplorerRoot({ scope: "user:u1", kind: "user" });
    expect(root?.name).toBeNull();
    expect(root?.can_manage).toBe(false);
  });
});

describe("the Explorer's folders", () => {
  it("keeps a folder's id, parent, name and update time", () => {
    expect(
      parseExplorerFolder({
        folder_id: "dfol_1",
        parent_id: "dfol_0",
        name: "Reports",
        updated_at: "2026-11-02T00:00:00.000Z",
      }),
    ).toEqual({
      folder_id: "dfol_1",
      parent_id: "dfol_0",
      name: "Reports",
      updated_at: "2026-11-02T00:00:00.000Z",
    });
  });

  it("reads a root folder's missing parent as null", () => {
    expect(parseExplorerFolder({ folder_id: "dfol_1", name: "Reports" })?.parent_id).toBeNull();
  });

  it("drops an entry that does not name a folder", () => {
    expect(parseExplorerFolder({ name: "No id" })).toBeNull();
    expect(parseExplorerFolder(null)).toBeNull();
  });
});

describe("a location's contents", () => {
  const resource = {
    resource_id: "dres_1",
    display_name: "Notes",
    protocol_ref: "json",
  };

  it("keeps the path, the child folders and the Resources, with the next cursor", () => {
    const parsed = parseExplorerContents({
      scope: "user:u1",
      folder: "dfol_2",
      path: [
        { folder_id: "dfol_1", name: "Work" },
        { folder_id: "dfol_2", name: "Reports" },
      ],
      can_manage: true,
      folders: [{ folder_id: "dfol_3", parent_id: "dfol_2", name: "Drafts" }],
      resources: [resource],
      next_cursor: "cursor_1",
    });
    expect(parsed?.scope).toBe("user:u1");
    expect(parsed?.folder).toBe("dfol_2");
    // The API names the current folder as an object; its id is what the web keeps.
    expect(
      parseExplorerContents({
        scope: "user:u1",
        folder: { folder_id: "dfol_2", name: "Reports" },
      })?.folder,
    ).toBe("dfol_2");
    expect(parsed?.path.map((entry) => entry.name)).toEqual(["Work", "Reports"]);
    expect(parsed?.can_manage).toBe(true);
    expect(parsed?.folders.map((folder) => folder.folder_id)).toEqual(["dfol_3"]);
    expect(parsed?.resources.map((entry) => entry.resource_id)).toEqual(["dres_1"]);
    expect(parsed?.next_cursor).toBe("cursor_1");
  });

  it("reads the root as no folder and no path", () => {
    const parsed = parseExplorerContents({
      scope: "user:u1",
      folders: [],
      resources: [],
    });
    expect(parsed?.folder).toBeNull();
    expect(parsed?.path).toEqual([]);
    expect(parsed?.next_cursor).toBeNull();
  });

  it("answers null for a body it cannot place", () => {
    expect(parseExplorerContents({ folders: [], resources: [] })).toBeNull();
    expect(parseExplorerContents("junk")).toBeNull();
  });

  it("drops folder and Resource entries it cannot draw", () => {
    const parsed = parseExplorerContents({
      scope: "user:u1",
      folders: [{ name: "No id" }],
      resources: [{ display_name: "No id" }, resource],
    });
    expect(parsed?.folders).toEqual([]);
    expect(parsed?.resources.map((entry) => entry.resource_id)).toEqual(["dres_1"]);
  });
});

describe("search results", () => {
  it("place each folder and Resource under its scope and path", () => {
    const parsed = parseExplorerSearch({
      folders: [
        {
          folder_id: "dfol_1",
          parent_id: null,
          name: "Reports",
          scope: "organization:org_1",
          path: [{ folder_id: "dfol_0", name: "Work" }],
        },
      ],
      resources: [
        {
          resource_id: "dres_1",
          display_name: "Notes",
          protocol_ref: "json",
          scope: "user:u1",
          path: [{ folder_id: "dfol_2", name: "Reports" }],
        },
      ],
    });
    expect(parsed.folders[0]?.scope).toBe("organization:org_1");
    expect(parsed.folders[0]?.path[0]?.name).toBe("Work");
    expect(parsed.resources[0]?.scope).toBe("user:u1");
    expect(parsed.resources[0]?.resource.resource_id).toBe("dres_1");
    expect(parsed.resources[0]?.path[0]?.name).toBe("Reports");
  });

  it("reads a Resource nested under resource the same way", () => {
    const parsed = parseExplorerSearch({
      resources: [
        {
          scope: "user:u1",
          path: [],
          resource: { resource_id: "dres_2", display_name: "Board" },
        },
      ],
    });
    expect(parsed.resources[0]?.resource.resource_id).toBe("dres_2");
  });

  it("drops entries without an identity", () => {
    expect(
      parseExplorerSearch({ folders: [{ name: "x" }], resources: [{ scope: "user:u1" }] }),
    ).toEqual({ folders: [], resources: [] });
  });
});

describe("the apps that can open a Resource", () => {
  it("keeps each candidate's Instance, name, icon and flags", () => {
    expect(
      parseExplorerAppCandidate({
        instance_id: "cinst_1",
        display_name: "Task Board",
        icon_color: "violet",
        icon_glyph: "TB",
        icon_image_path: "/icons/1.png",
        listing_icon_url: "https://host.example/icon.png",
        connected: true,
        can_use: true,
      }),
    ).toEqual({
      instance_id: "cinst_1",
      display_name: "Task Board",
      icon_color: "violet",
      icon_glyph: "TB",
      icon_image_path: "/icons/1.png",
      listing_icon_url: "https://host.example/icon.png",
      connected: true,
      can_use: true,
    });
  });

  it("treats a candidate the API does not mark as unusable as openable", () => {
    expect(parseExplorerAppCandidate({ instance_id: "cinst_1" })?.can_use).toBe(true);
    expect(parseExplorerAppCandidate({ instance_id: "cinst_1", can_use: false })?.can_use).toBe(false);
  });

  it("drops a candidate that does not name an Instance", () => {
    expect(parseExplorerAppCandidate({ display_name: "No instance" })).toBeNull();
  });

  it("reads the default Instance and the candidates, and null without a candidates field", () => {
    const parsed = parseExplorerResourceApps({
      default_instance_id: "cinst_2",
      candidates: [{ instance_id: "cinst_1" }, { display_name: "junk" }],
    });
    expect(parsed?.default_instance_id).toBe("cinst_2");
    expect(parsed?.candidates.map((entry) => entry.instance_id)).toEqual(["cinst_1"]);
    expect(parseExplorerResourceApps({ default_instance_id: "cinst_1" })).toBeNull();
  });
});

describe("a folder deletion's counts", () => {
  it("reads how many folders went and how many Resources moved", () => {
    expect(
      parseExplorerFolderDeletion({
        deleted_folders: 2,
        moved_resources: 3,
        moved_to: "dfol_1",
      }),
    ).toEqual({ deleted_folders: 2, moved_resources: 3, moved_to: "dfol_1" });
  });

  it("counts a missing count as zero", () => {
    expect(parseExplorerFolderDeletion({})).toEqual({
      deleted_folders: 0,
      moved_resources: 0,
      moved_to: null,
    });
  });
});

describe("a Resource's description", () => {
  it("keeps the description when one was written", () => {
    expect(
      parseResourceDescription({
        resource_id: "dres_1",
        description: "// notes",
        description_version: 2,
        updated_at: "2026-11-02T00:00:00.000Z",
      }),
    ).toEqual({
      resource_id: "dres_1",
      description: "// notes",
      description_version: 2,
      updated_at: "2026-11-02T00:00:00.000Z",
    });
  });

  it("reads an empty description as null", () => {
    expect(
      parseResourceDescription({ resource_id: "dres_1", description: "  " })?.description,
    ).toBeNull();
  });

  it("answers null for a body without a Resource", () => {
    expect(parseResourceDescription({ description: "x" })).toBeNull();
  });
});

describe("the Explorer's queries", () => {
  it("asks for one scope's folders", () => {
    expect(explorerFoldersQuery("organization:org 1")).toBe(
      "/v1/data-explorer/folders?scope=organization%3Aorg+1",
    );
  });

  it("asks a location for its contents with the order, and adds the paging and folder only when set", () => {
    expect(explorerContentsQuery({ scope: "user:u1", sort: "updated_desc" })).toBe(
      "/v1/data-explorer/contents?scope=user%3Au1&sort=updated_desc",
    );
    const paged = explorerContentsQuery({
      scope: "user:u1",
      folder: "dfol_1",
      after: "cursor_1",
      sort: "name_asc",
    });
    const params = new URL(paged, "https://host.example").searchParams;
    expect(params.get("scope")).toBe("user:u1");
    expect(params.get("folder")).toBe("dfol_1");
    expect(params.get("after")).toBe("cursor_1");
    expect(params.get("sort")).toBe("name_asc");
  });

  it("searches every scope the person can read", () => {
    expect(explorerSearchQuery("release notes")).toBe(
      "/v1/data-explorer/search?q=release+notes",
    );
  });
});
