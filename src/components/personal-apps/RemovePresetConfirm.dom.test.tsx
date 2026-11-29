// @vitest-environment jsdom
//
// The preset removal question. The way back ("nothing is deleted; add it
// again from Discover") is not core copy: Discover is a hosted surface, so
// the distribution that installs presets supplies the note. A distribution
// with no presets has no note to show.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";

import { coreExtensions } from "@/app/extensions/core";
import { installExtensions } from "@/app/extensions/registry";
import RemovePresetConfirm from "./RemovePresetConfirm";

const NOTE = "Nothing is deleted — you can add it again from Discover.";

let container: HTMLDivElement;
let root: Root | null = null;

async function mount() {
  await act(async () => {
    root = createRoot(container);
    root.render(
      createElement(RemovePresetConfirm, {
        appName: "Plaza",
        onCancel: () => {},
        onRemove: () => {},
      }),
    );
  });
}

beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  installExtensions(coreExtensions);
});

afterEach(() => {
  act(() => root?.unmount());
  root = null;
  container.remove();
  installExtensions(coreExtensions);
});

describe("RemovePresetConfirm", () => {
  it("renders the note the preset-installing distribution supplies", async () => {
    installExtensions(coreExtensions, { library: { presetRemovalNote: NOTE } });
    await mount();
    const note = container.querySelector(".app-panel-confirm-lead");
    expect(note?.textContent).toBe(NOTE);
  });

  it("renders no note when the distribution supplies none", async () => {
    await mount();
    expect(container.querySelector(".app-panel-confirm-lead")).toBeNull();
    expect(container.querySelector(".app-panel-confirm-title")?.textContent).toBe(
      "Remove Plaza from My Apps?",
    );
  });
});
