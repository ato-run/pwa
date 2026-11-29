// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { atoBranding } from "@/app/branding";
import { buildAiConnectionPrompt } from "@/app/aiConnection/connectionPrompt";
import { coreExtensions } from "@/app/extensions/core";
import { installExtensions } from "@/app/extensions/registry";
import InstanceSettingsContent from "@/components/personal-apps/appDetail/InstanceSettingsContent";
import { selfhostExtensions } from "./SelfhostApp";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;


const owned = vi.hoisted(() => ({
  app: {
    instance_id: "cinst_1",
    compute_id: "cmp_1",
    schema_id: "csch_1",
    display_name: "Memos",
    default_display_name: "Memos",
    icon_color: null,
    icon_glyph: null,
    icon_image_path: null,
    listing_icon_url: null,
    role: "owner",
    origin_kind: "local_upload",
    origin_key: null,
    discover_app_id: null,
    host_slug: "cinst-1",
    app_url: "https://memos.acme.test/",
    status: "active",
    created_at: null,
    updated_at: null,
  },
}));

vi.mock("@/selfhost/InstanceControls", () => ({
  default: () => null,
  useOwnedInstance: () => ({
    loaded: { app: owned.app, volume: null },
    error: "",
  }),
}));

const writeText = vi.fn<(text: string) => Promise<void>>();
let host: HTMLDivElement;
let root: Root | null = null;

beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  writeText.mockReset();
  writeText.mockResolvedValue(undefined);
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: { writeText },
  });
  // The same set the self-hosted entry installs: the brand's name is the
  // deployment name, and the installation's own origin is the MCP endpoint.
  installExtensions(
    coreExtensions,
    selfhostExtensions([], {
      ...atoBranding,
      name: "Acme",
      pageTitle: "Acme Ato",
      custom: true,
    }),
  );
});

afterEach(async () => {
  await act(async () => root?.unmount());
  root = null;
  host.remove();
  installExtensions(coreExtensions);
  delete (navigator as { clipboard?: unknown }).clipboard;
});

it("offers Use with AI in the self-hosted Instance's details", async () => {
  await act(async () => {
    root = createRoot(host);
    root.render(
      createElement(InstanceSettingsContent, {
        instanceId: "cinst_1",
        userId: "u1",
        activeTab: "overview",
        onSelectTab: () => {},
        onBack: () => {},
        onDeleted: () => {},
        onOpenSibling: () => {},
        onNavigate: () => {},
      }),
    );
  });
  const button = Array.from(
    host.querySelectorAll<HTMLButtonElement>(".app-details-action"),
  ).find((candidate) => candidate.textContent?.includes("Use with AI"));
  expect(button).not.toBeUndefined();

  await act(async () => {
    button!.click();
    await Promise.resolve();
    await Promise.resolve();
  });

  expect(writeText).toHaveBeenCalledOnce();
  expect(writeText.mock.calls[0][0]).toBe(
    buildAiConnectionPrompt(
      {
        mcpUrl: `${window.location.origin}/v1/mcp`,
        deploymentName: "Acme Ato",
      },
      {
        kind: "app",
        appName: "Memos",
        instanceId: "cinst_1",
        appUrl: "https://memos.acme.test/",
      },
      "en",
    ),
  );
  expect(writeText.mock.calls[0][0]).toContain(
    `- Ato MCP: ${window.location.origin}/v1/mcp`,
  );
});
