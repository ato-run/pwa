// @vitest-environment jsdom
//
// The self-hosted import screen asks for a Runner as before, but the bundle
// decides where it runs: a Static Web route is served by the host itself, so
// it imports on managed placement even when no Runner is connected; every
// other route still needs the Runner the person chose.
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
  importPortableApplication: vi.fn(),
  addStoppedPortableApplication: vi.fn(),
  listRunners: vi.fn(),
  refreshMyApps: vi.fn(),
}));
vi.mock("@/api/portableApplicationClient", () => ({
  importPortableApplication: api.importPortableApplication,
  addStoppedPortableApplication: api.addStoppedPortableApplication,
}));
vi.mock("@/api/runnersClient", () => ({
  RunnersApiClient: class {
    listRunners() {
      return api.listRunners();
    }
  },
}));
vi.mock("@/components/personal-apps/myAppsStore", () => ({
  refreshMyApps: api.refreshMyApps,
}));

import PortableImportPage from "./PortableImportPage";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Route = { derivation_ref: string; realization: string };
type PlacementResolver = (route: Route) => unknown;

/** Where the import client takes the placement; asked once validation selected the route. */
function placementOf(args: unknown[]): PlacementResolver {
  return args[5] as PlacementResolver;
}

/** `addStoppedPortableApplication` takes the placement before the D resolver. */
function stoppedPlacementOf(args: unknown[]): PlacementResolver {
  return args[4] as PlacementResolver;
}

const staticRoute: Route = {
  derivation_ref: `sha256:${"a".repeat(64)}`,
  realization: "static_web",
};

let container: HTMLDivElement;
let root: Root | null = null;
let navigated: string[] = [];

function flush(): Promise<void> {
  return act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

async function render(): Promise<void> {
  container = document.createElement("div");
  document.body.appendChild(container);
  await act(async () => {
    root = createRoot(container);
    root.render(
      <PortableImportPage
        session={{}}
        onNavigate={(route) => navigated.push(route)}
      />,
    );
  });
  await flush();
}

async function chooseFile(): Promise<void> {
  const input = container.querySelector<HTMLInputElement>('input[type="file"]')!;
  Object.defineProperty(input, "files", {
    configurable: true,
    value: [new File(["capsule"], "app.capsule")],
  });
  await act(async () => {
    input.dispatchEvent(new Event("change", { bubbles: true }));
  });
}

function runButton(): HTMLButtonElement {
  return container.querySelector<HTMLButtonElement>('button[value="run"]')!;
}

function addButton(): HTMLButtonElement {
  return container.querySelector<HTMLButtonElement>('button[value="stopped"]')!;
}

async function submit(button: HTMLButtonElement): Promise<void> {
  const form = button.closest("form")!;
  await act(async () => {
    form.requestSubmit(button);
  });
  await flush();
}

beforeEach(() => {
  vi.clearAllMocks();
  api.listRunners.mockResolvedValue([]);
  api.refreshMyApps.mockResolvedValue(undefined);
  navigated = [];
});

afterEach(() => {
  act(() => root?.unmount());
  root = null;
  container?.remove();
});

describe("self-hosted import placement", () => {
  it("imports a Static Web app on managed placement with no Runner connected", async () => {
    let placement: unknown;
    api.importPortableApplication.mockImplementation(
      async (...args: unknown[]) => {
        placement = placementOf(args)(staticRoute);
      },
    );

    await render();
    await chooseFile();
    await submit(runButton());

    expect(api.importPortableApplication).toHaveBeenCalledTimes(1);
    expect(placement).toEqual({ kind: "managed" });
    expect(navigated).toEqual(["/"]);
    expect(container.querySelector("[role=alert]")).toBeNull();
  });

  it("requires a Runner for a route that is not Static Web", async () => {
    api.importPortableApplication.mockImplementation(
      async (...args: unknown[]) => {
        // The real client asks only after validation; with no Runner chosen
        // the screen's resolver refuses instead of importing.
        placementOf(args)({ ...staticRoute, realization: "process" });
      },
    );

    await render();
    await chooseFile();
    await submit(runButton());

    expect(container.querySelector("[role=alert]")?.textContent).toBe(
      "Choose a Runner for this app.",
    );
    expect(navigated).toEqual([]);
  });

  it("runs a non-static route on the Runner the person chose", async () => {
    api.listRunners.mockResolvedValue([
      {
        id: "runner-1",
        display_name: "Mac",
        online: true,
        status: "active",
        management_kind: "personal",
      },
    ]);
    let placement: unknown;
    api.importPortableApplication.mockImplementation(
      async (...args: unknown[]) => {
        placement = placementOf(args)({ ...staticRoute, realization: "oci" });
      },
    );

    await render();
    const radio = container.querySelector<HTMLInputElement>(
      'input[name="portable-runner"]',
    )!;
    await act(async () => {
      radio.click();
    });
    await chooseFile();
    await submit(runButton());

    expect(placement).toEqual({ kind: "user_runner", runner_id: "runner-1" });
  });

  it("adds a Static Web app to the Library on managed placement without a Runner", async () => {
    let placement: unknown;
    api.addStoppedPortableApplication.mockImplementation(
      async (...args: unknown[]) => {
        placement = stoppedPlacementOf(args)(staticRoute);
      },
    );

    await render();
    await chooseFile();
    await submit(addButton());

    expect(api.addStoppedPortableApplication).toHaveBeenCalledTimes(1);
    expect(placement).toEqual({ kind: "managed" });
    expect(navigated).toEqual(["/"]);
  });
});
