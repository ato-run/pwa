import { describe, expect, it, vi, afterEach } from "vitest";

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("isDiscoveryWorkspaceEnabled", () => {
  it.each([undefined, "", "false", "0", "TRUE", "yes"])("fails closed for %s", async (value) => {
    vi.stubEnv("VITE_DISCOVERY_WORKSPACE_ENABLED", value);
    const { isDiscoveryWorkspaceEnabled } = await import("./featureFlags");
    expect(isDiscoveryWorkspaceEnabled()).toBe(false);
  });

  it.each(["true", "1"])("enables on explicit %s", async (value) => {
    vi.stubEnv("VITE_DISCOVERY_WORKSPACE_ENABLED", value);
    const { isDiscoveryWorkspaceEnabled } = await import("./featureFlags");
    expect(isDiscoveryWorkspaceEnabled()).toBe(true);
  });
});

describe("isDiscoveryLibraryRailEnabled", () => {
  it.each([undefined, "", "false", "0", "TRUE", "yes"])("fails closed for %s", async (value) => {
    vi.stubEnv("VITE_DISCOVERY_LIBRARY_RAIL_ENABLED", value);
    const { isDiscoveryLibraryRailEnabled } = await import("./featureFlags");
    expect(isDiscoveryLibraryRailEnabled()).toBe(false);
  });

  it.each(["true", "1"])("enables on explicit %s", async (value) => {
    vi.stubEnv("VITE_DISCOVERY_LIBRARY_RAIL_ENABLED", value);
    const { isDiscoveryLibraryRailEnabled } = await import("./featureFlags");
    expect(isDiscoveryLibraryRailEnabled()).toBe(true);
  });
});

describe("isDiscoverBindingLaunchEnabled", () => {
  it("is off by default and for a non-explicit value", async () => {
    vi.stubEnv("VITE_DISCOVER_BINDING_LAUNCH", undefined as unknown as string);
    const { isDiscoverBindingLaunchEnabled } = await import("./featureFlags");
    expect(isDiscoverBindingLaunchEnabled()).toBe(false);
    for (const value of ["", "false", "0", "TRUE", "yes"]) {
      vi.stubEnv("VITE_DISCOVER_BINDING_LAUNCH", value);
      expect(isDiscoverBindingLaunchEnabled()).toBe(false);
    }
  });

  it("enables only on an explicit true/1", async () => {
    for (const value of ["true", "1"]) {
      vi.stubEnv("VITE_DISCOVER_BINDING_LAUNCH", value);
      const { isDiscoverBindingLaunchEnabled } = await import("./featureFlags");
      expect(isDiscoverBindingLaunchEnabled()).toBe(true);
    }
  });
});

describe("isWidgetsEnabled", () => {
  it("fails closed when the flag is unset", async () => {
    vi.stubEnv("VITE_WIDGETS_ENABLED", undefined as unknown as string);
    const { isWidgetsEnabled } = await import("./featureFlags");
    expect(isWidgetsEnabled()).toBe(false);
  });

  it("fails closed for non-true values", async () => {
    vi.stubEnv("VITE_WIDGETS_ENABLED", "0");
    const { isWidgetsEnabled } = await import("./featureFlags");
    expect(isWidgetsEnabled()).toBe(false);
  });

  it("enables only on an explicit true", async () => {
    vi.stubEnv("VITE_WIDGETS_ENABLED", "true");
    const { isWidgetsEnabled } = await import("./featureFlags");
    expect(isWidgetsEnabled()).toBe(true);
  });
});
