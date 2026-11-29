// @vitest-environment jsdom
/**
 * The launcher cache's claims, as tests.
 *
 * All of them are about the same decision: My Apps draws what it knew and
 * reconciles afterwards. The failure mode being guarded against is the
 * previous behaviour — an empty screen while a request was in flight, and an
 * EMPTIED screen when that request failed.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

import { accountApiBase } from "@/app/connection";
import type { PersonalApp } from "@/components/personal-apps/types";

const listMock = vi.fn();
vi.mock("@/components/personal-apps/computeClient", () => ({
  computeClient: { list: () => listMock() },
  iconImageUrl: (path: string | null) => path,
}));

import {
  adoptMyAppsUser,
  clearMyApps,
  getMyAppsState,
  hasCachedMyApps,
  refreshMyApps,
  removeMyAppCompute,
  resetMyAppsStoreForTests,
  upsertMyApp,
} from "@/components/personal-apps/myAppsStore";

function app(overrides: Partial<PersonalApp> = {}): PersonalApp {
  return {
    instance_id: "cinst_1",
    compute_id: "cmp_1",
    schema_id: "csch_1",
    display_name: "2048",
    default_display_name: "2048",
    icon_color: null,
    icon_glyph: null,
    icon_image_path: null,
    listing_icon_url: null,
    role: "owner",
    origin_kind: "local_upload",
    origin_key: null,
    host_slug: "cinst-1",
    app_url: "https://cinst-1.app.ato.run/",
    status: "active",
    created_at: "2026-09-01T00:00:00.000Z",
    updated_at: "2026-09-02T00:00:00.000Z",
    ...overrides,
  };
}

function snapshotKey(userId: string): string {
  return `ato.my-apps.snapshot.v1:${accountApiBase()}:${userId}`;
}

function lastUserKey(): string {
  return `ato.my-apps.last-user.v1:${accountApiBase()}`;
}

function seed(userId: string, instances: PersonalApp[]): void {
  window.localStorage.setItem(lastUserKey(), userId);
  window.localStorage.setItem(
    snapshotKey(userId),
    JSON.stringify({ version: 1, userId, savedAt: Date.now(), instances }),
  );
}

beforeEach(() => {
  window.localStorage.clear();
  listMock.mockReset();
  resetMyAppsStoreForTests();
});

describe("painting before fetching", () => {
  it("reads the last account's snapshot synchronously", () => {
    seed("u1", [app({ display_name: "Cached Notes" })]);
    // No await anywhere: this is what the first frame has to be able to draw.
    expect(hasCachedMyApps()).toBe(true);
    expect(getMyAppsState().instances?.[0].display_name).toBe("Cached Notes");
    expect(getMyAppsState().userId).toBe("u1");
  });

  it("has nothing to paint on a device that has never been here", () => {
    expect(hasCachedMyApps()).toBe(false);
    expect(getMyAppsState().instances).toBeNull();
  });

  it("ignores a snapshot from a shape this build does not know", () => {
    window.localStorage.setItem(lastUserKey(), "u1");
    window.localStorage.setItem(
      snapshotKey("u1"),
      JSON.stringify({ version: 99, userId: "u1", instances: [app()] }),
    );
    expect(hasCachedMyApps()).toBe(false);
  });

  it("stores launcher metadata only — never a fact about right now", async () => {
    adoptMyAppsUser("u1");
    listMock.mockResolvedValue({
      instances: [app({ runtime_state: "ready", execution_provider: "managed_cloud" })],
    });
    await refreshMyApps();
    const stored = JSON.parse(
      window.localStorage.getItem(snapshotKey("u1")) ?? "{}",
    );
    expect(stored.instances[0].display_name).toBe("2048");
    expect("runtime_state" in stored.instances[0]).toBe(false);
    expect("execution_provider" in stored.instances[0]).toBe(false);
  });
});

describe("a failed refresh is not an empty home screen", () => {
  it("keeps the cached tiles and records the failure", async () => {
    seed("u1", [app({ display_name: "Cached Notes" })]);
    adoptMyAppsUser("u1");
    listMock.mockRejectedValue(new Error("offline"));
    await refreshMyApps();
    expect(getMyAppsState().instances).toHaveLength(1);
    expect(getMyAppsState().error).toBe("offline");
    // And the durable copy is untouched, so the next cold start still paints.
    expect(window.localStorage.getItem(snapshotKey("u1"))).not.toBeNull();
  });

  it("is the screen's error only when there is nothing cached", async () => {
    listMock.mockRejectedValue(new Error("offline"));
    await refreshMyApps();
    expect(getMyAppsState().instances).toBeNull();
    expect(getMyAppsState().error).toBe("offline");
  });
});

describe("revalidation", () => {
  it("coalesces the signals that arrive together", async () => {
    listMock.mockResolvedValue({ instances: [app()] });
    await refreshMyApps();
    await refreshMyApps();
    await refreshMyApps();
    expect(listMock).toHaveBeenCalledTimes(1);
  });

  it("is single-flight while a request is in the air", async () => {
    let resolve!: (value: { instances: PersonalApp[] }) => void;
    listMock.mockImplementation(
      () =>
        new Promise<{ instances: PersonalApp[] }>((r) => {
          resolve = r;
        }),
    );
    const first = refreshMyApps();
    const second = refreshMyApps();
    expect(listMock).toHaveBeenCalledTimes(1);
    resolve({ instances: [app()] });
    await Promise.all([first, second]);
  });

  it("refetches when somebody just changed something", async () => {
    listMock.mockResolvedValue({ instances: [app()] });
    await refreshMyApps();
    await refreshMyApps({ force: true });
    expect(listMock).toHaveBeenCalledTimes(2);
  });
});

describe("whose apps these are", () => {
  it("ignores a delayed list from the previous account after a switch", async () => {
    adoptMyAppsUser("u1");
    let finishOld!: (value: { instances: PersonalApp[] }) => void;
    listMock.mockImplementationOnce(() => new Promise(resolve => { finishOld = resolve; }));
    const old = refreshMyApps();
    adoptMyAppsUser("u2");
    listMock.mockResolvedValueOnce({ instances: [app({ display_name: "User two" })] });
    await refreshMyApps();
    finishOld({ instances: [app({ display_name: "User one" })] });
    await old;
    expect(getMyAppsState().userId).toBe("u2");
    expect(getMyAppsState().instances?.map(item => item.display_name)).toEqual(["User two"]);
    expect(window.localStorage.getItem(snapshotKey("u2"))).not.toContain("User one");
  });

  it("ignores a delayed list after sign-out", async () => {
    adoptMyAppsUser("u1");
    let finish!: (value: { instances: PersonalApp[] }) => void;
    listMock.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    const request = refreshMyApps();
    clearMyApps();
    finish({ instances: [app({ display_name: "Private" })] });
    await request;
    expect(getMyAppsState().instances).toBeNull();
    expect(window.localStorage.getItem(snapshotKey("u1"))).toBeNull();
  });
  it("drops the previous account's tiles the moment the session says so", () => {
    seed("u1", [app({ display_name: "Cached Notes" })]);
    expect(hasCachedMyApps()).toBe(true);
    adoptMyAppsUser("u2");
    expect(getMyAppsState().instances).toBeNull();
    expect(getMyAppsState().userId).toBe("u2");
  });

  it("gives each account back its own snapshot", () => {
    seed("u1", [app({ display_name: "Alpha" })]);
    window.localStorage.setItem(
      snapshotKey("u2"),
      JSON.stringify({
        version: 1,
        userId: "u2",
        savedAt: Date.now(),
        instances: [app({ display_name: "Beta" })],
      }),
    );
    adoptMyAppsUser("u2");
    expect(getMyAppsState().instances?.[0].display_name).toBe("Beta");
  });

  it("erases everything on sign-out", () => {
    seed("u1", [app()]);
    adoptMyAppsUser("u1");
    clearMyApps();
    expect(getMyAppsState().instances).toBeNull();
    expect(window.localStorage.getItem(snapshotKey("u1"))).toBeNull();
    expect(window.localStorage.getItem(lastUserKey())).toBeNull();
  });
});

describe("write-through", () => {
  it("puts a just-added App on the home screen without a refresh", () => {
    adoptMyAppsUser("u1");
    upsertMyApp(app({ instance_id: "cinst_new", display_name: "New App" }));
    expect(getMyAppsState().instances?.[0].display_name).toBe("New App");
    expect(listMock).not.toHaveBeenCalled();
    // Durable immediately: a reload right after adding still shows it.
    const stored = JSON.parse(
      window.localStorage.getItem(snapshotKey("u1")) ?? "{}",
    );
    expect(stored.instances).toHaveLength(1);
  });

  it("replaces an App in place when it is re-read, rather than duplicating it", () => {
    adoptMyAppsUser("u1");
    upsertMyApp(app());
    upsertMyApp(app({ display_name: "Renamed" }));
    expect(getMyAppsState().instances).toHaveLength(1);
    expect(getMyAppsState().instances?.[0].display_name).toBe("Renamed");
  });

  it("takes a removed App off the screen before anything is re-read", () => {
    adoptMyAppsUser("u1");
    upsertMyApp(app({ instance_id: "a", compute_id: "cmp_a" }));
    upsertMyApp(app({ instance_id: "b", compute_id: "cmp_b" }));
    removeMyAppCompute("cmp_a");
    expect(getMyAppsState().instances?.map((i) => i.compute_id)).toEqual([
      "cmp_b",
    ]);
  });
});
