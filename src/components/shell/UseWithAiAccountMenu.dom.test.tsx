// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { buildAiConnectionPrompt } from "@/app/aiConnection/connectionPrompt";
import type { AccountUser } from "@/auth/accountTypes";
import { coreExtensions } from "@/app/extensions/core";
import { installExtensions } from "@/app/extensions/registry";
import CoreHeader, { ShellHeader } from "./ShellHeader";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;


const AI = {
  mcpUrl: "https://mcp.example.test/v1/mcp",
  deploymentName: "Example Ato",
};

const USER: AccountUser = { id: "u1", email: "demo@ato.run", name: "Demo" };

const writeText = vi.fn<(text: string) => Promise<void>>();
let host: HTMLDivElement;
let root: Root | null = null;

async function mount(element: ReturnType<typeof createElement>) {
  await act(async () => {
    root = createRoot(host);
    root.render(element);
  });
}

async function openMenu() {
  await act(async () => {
    host.querySelector<HTMLButtonElement>(".gallery-avatar-btn")!.click();
  });
}

function menuRow(label: string): HTMLButtonElement | undefined {
  return Array.from(
    host.querySelectorAll<HTMLButtonElement>('[role="menuitem"]'),
  ).find(
    (row) =>
      row.querySelector(".account-menu-item-label")?.textContent === label,
  );
}

async function clickRow(label: string) {
  await act(async () => {
    menuRow(label)!.click();
    await Promise.resolve();
    await Promise.resolve();
  });
}

beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  writeText.mockReset();
  writeText.mockResolvedValue(undefined);
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: { writeText },
  });
});

afterEach(async () => {
  await act(async () => root?.unmount());
  root = null;
  host.remove();
  installExtensions(coreExtensions);
  delete (navigator as { clipboard?: unknown }).clipboard;
});

describe("Use with AI in the account menu", () => {
  it("copies the account prompt from the shared menu", async () => {
    installExtensions(coreExtensions, { ai: AI });
    await mount(
      createElement(ShellHeader, {
        user: USER,
        onNavigate: () => {},
        className: "gallery-header",
      }),
    );
    await openMenu();
    expect(menuRow("Use with AI")).not.toBeUndefined();
    await clickRow("Use with AI");

    expect(writeText).toHaveBeenCalledOnce();
    expect(writeText.mock.calls[0][0]).toBe(
      buildAiConnectionPrompt(AI, { kind: "account" }, "en"),
    );
    expect(writeText.mock.calls[0][0]).toContain(
      "- Ato environment: Example Ato",
    );
    expect(
      document.querySelector(".ai-prompt-toast")?.textContent,
    ).toBe("Copied. Paste it into the AI you use.");
  });

  it("is in the self-hosted core header's menu too", async () => {
    installExtensions(coreExtensions, { ai: AI });
    await mount(
      createElement(CoreHeader, {
        user: USER,
        onNavigate: () => {},
      }),
    );
    await openMenu();
    await clickRow("Use with AI");
    expect(writeText.mock.calls[0][0]).toBe(
      buildAiConnectionPrompt(AI, { kind: "account" }, "en"),
    );
  });

  it("explains a deployment without an AI connection instead of copying", async () => {
    installExtensions(coreExtensions);
    await mount(
      createElement(ShellHeader, {
        user: USER,
        onNavigate: () => {},
        className: "gallery-header",
      }),
    );
    await openMenu();
    await clickRow("Use with AI");
    expect(writeText).not.toHaveBeenCalled();
    expect(
      document.querySelector(".ai-prompt-toast")?.textContent,
    ).toBe(
      "This Ato environment does not support connections from external AI.",
    );
  });
});
