// @vitest-environment jsdom
import { act, lazy } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import DeferredView from "./DeferredView";
import { SettingsErrorBoundary } from "./settings/SettingsUI";
import { isStaleBuild, resetStaleBuildForTests } from "../app/staleBuild";

let root: Root | undefined;
let container: HTMLDivElement;
afterEach(async () => {
  if (root) await act(async () => root!.unmount());
  container?.remove();
  vi.restoreAllMocks();
});

describe("deferred screens", () => {
  it("keeps an existing app mounted while details load", async () => {
    let finish!: (module: { default: () => JSX.Element }) => void;
    const Details = lazy(() => new Promise<{ default: () => JSX.Element }>(resolve => { finish = resolve; }));
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    await act(async () => {
      root!.render(<><input aria-label="Live app" defaultValue="saved draft" /><DeferredView><Details /></DeferredView></>);
    });
    const app = container.querySelector("input")!;
    app.value = "unsaved work";
    expect(container.querySelector('[role="status"]')?.textContent).toBe("Loading…");
    await act(async () => { finish({ default: () => <div role="dialog">App details</div> }); });
    expect(container.querySelector("input")).toBe(app);
    expect(app.value).toBe("unsaved work");
    expect(container.querySelector('[role="dialog"]')?.textContent).toBe("App details");
  });

  it("offers recovery after a failed import without removing the surrounding app", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const Failed = lazy(() => Promise.reject(new Error("Unable to fetch view")));
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    await act(async () => {
      root!.render(<><input aria-label="Live app" defaultValue="saved draft" /><DeferredView><Failed /></DeferredView></>);
    });
    expect(container.querySelector("input")?.value).toBe("saved draft");
    expect(container.querySelector('[role="alert"]')?.textContent).toContain("couldn’t be loaded");
    expect(container.querySelector("button")?.textContent).toBe("Reload page");
  });

  it("names a chunk missing after a deploy as an update and reloads only when asked", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const Failed = lazy(() => Promise.reject(new TypeError("Failed to fetch dynamically imported module: https://ato.run/assets/HomeSplitView-Czj6ay_o.js")));
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    await act(async () => {
      root!.render(<><input aria-label="Live app" defaultValue="unsaved" /><DeferredView><Failed /></DeferredView></>);
    });
    expect(container.querySelector("input")?.value).toBe("unsaved");
    expect(container.querySelector('[role="alert"]')?.textContent).toContain("Ato has been updated");
    expect(isStaleBuild()).toBe(true);
    resetStaleBuildForTests();
  });
});

for (const [name, Boundary] of [["screen", DeferredView], ["settings", SettingsErrorBoundary]] as const) {
  it(`${name} keeps healthy child state across routes and recovers a failed route`, async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    container = document.createElement("div"); document.body.append(container); root = createRoot(container);
    const View = ({ fail = false }: { fail?: boolean }) => {
      if (fail) throw new Error("view failed");
      return <input defaultValue="initial" />;
    };
    await act(async () => root!.render(<Boundary resetKey="a"><View /></Boundary>));
    const input = container.querySelector("input")!; input.value = "draft";
    await act(async () => root!.render(<Boundary resetKey="b"><View /></Boundary>));
    expect(container.querySelector("input")).toBe(input);
    expect(input.value).toBe("draft");
    await act(async () => root!.render(<Boundary resetKey="b"><View fail /></Boundary>));
    expect(container.querySelector('[role="alert"]')).toBeTruthy();
    await act(async () => root!.render(<Boundary resetKey="c"><View /></Boundary>));
    expect(container.querySelector('[role="alert"]')).toBeNull();
    expect(container.querySelector("input")).toBeTruthy();
  });
}
