// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { buildAiConnectionPrompt } from "@/app/aiConnection/connectionPrompt";
import { coreExtensions } from "@/app/extensions/core";
import { installExtensions } from "@/app/extensions/registry";
import { setLocale } from "@/i18n/locale";
import {
  AiPromptButton,
  AiPromptFeedback,
  useAiPromptCopy,
  type AiAppPromptInput,
} from "./AiPromptCopy";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;


const AI = {
  mcpUrl: "https://mcp.example.test/v1/mcp",
  deploymentName: "Example Ato",
};

const APP: AiAppPromptInput = {
  appName: "Quick Notes",
  instanceId: "cinst_1",
  appUrl: "https://cinst-1.app.example.test/",
};

function Harness({ app }: { app: AiAppPromptInput | null }) {
  const prompt = useAiPromptCopy();
  return (
    <>
      <AiPromptButton
        className="instance-action"
        onClick={() => prompt.copyAppPrompt(app)}
      />
      <AiPromptButton
        className="account-action"
        iconOnly
        onClick={() => prompt.copyAccountPrompt()}
      />
      <AiPromptFeedback
        feedback={prompt.feedback}
        onDismiss={prompt.dismiss}
      />
    </>
  );
}

const writeText = vi.fn<(text: string) => Promise<void>>();
let host: HTMLDivElement;
let root: Root | null = null;

function installAi() {
  installExtensions(coreExtensions, { ai: AI });
}

async function mount(app: AiAppPromptInput | null) {
  await act(async () => {
    root = createRoot(host);
    root.render(createElement(Harness, { app }));
  });
}

async function click(selector: string) {
  await act(async () => {
    host.querySelector<HTMLButtonElement>(selector)!.click();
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
  installAi();
});

afterEach(async () => {
  await act(async () => root?.unmount());
  root = null;
  host.remove();
  installExtensions(coreExtensions);
  delete (navigator as { clipboard?: unknown }).clipboard;
  await setLocale("en");
});

describe("Use with AI on an Instance", () => {
  it("copies the connection prompt and confirms it", async () => {
    await mount(APP);
    await click(".instance-action");
    expect(writeText).toHaveBeenCalledOnce();
    expect(writeText.mock.calls[0][0]).toBe(
      buildAiConnectionPrompt(AI, { kind: "app", ...APP }, "en"),
    );
    expect(host.querySelector(".ai-prompt-toast")?.textContent).toBe(
      "Copied. Paste it into the AI you use.",
    );
    // No task: the prompt only asks the AI to connect and report readiness.
    expect(writeText.mock.calls[0][0]).not.toMatch(/password|token|secret/i);
  });
});

describe("Use with AI on a public Listing", () => {
  it("does not copy; it explains that the app must be in the Library first", async () => {
    await mount(null);
    await click(".instance-action");
    expect(writeText).not.toHaveBeenCalled();
    expect(host.querySelector(".ai-prompt-toast")?.textContent).toBe(
      "To use this with AI, first add the app to your Library",
    );
  });
});

describe("when the deployment offers no AI connection", () => {
  it("explains that instead of copying anything", async () => {
    installExtensions(coreExtensions);
    await mount(APP);
    await click(".instance-action");
    expect(writeText).not.toHaveBeenCalled();
    expect(host.querySelector(".ai-prompt-toast")?.textContent).toBe(
      "This Ato environment does not support connections from external AI.",
    );
  });
});

describe("when the clipboard is unavailable", () => {
  it("shows the prompt in a read-only, pre-selected field to copy by hand", async () => {
    writeText.mockRejectedValue(new Error("denied"));
    await mount(APP);
    await click(".instance-action");

    expect(host.querySelector(".ai-prompt-toast")).toBeNull();
    const dialog = host.querySelector<HTMLElement>('[role="dialog"]')!;
    expect(dialog).not.toBeNull();
    const field = dialog.querySelector("textarea")!;
    expect(field.readOnly).toBe(true);
    expect(field.value).toBe(
      buildAiConnectionPrompt(AI, { kind: "app", ...APP }, "en"),
    );
    expect(document.activeElement).toBe(field);
    expect(field.selectionStart).toBe(0);
    expect(field.selectionEnd).toBe(field.value.length);

    await act(async () => {
      Array.from(dialog.querySelectorAll<HTMLButtonElement>("button"))
        .find((button) => button.textContent === "Close")!
        .click();
    });
    expect(host.querySelector('[role="dialog"]')).toBeNull();
  });

  it("closes the manual-copy dialog with Escape", async () => {
    writeText.mockRejectedValue(new Error("denied"));
    await mount(APP);
    await click(".instance-action");
    await act(async () => {
      document.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
      );
    });
    expect(host.querySelector('[role="dialog"]')).toBeNull();
  });
});

describe("Use with AI for the account", () => {
  it("copies the account prompt with the deployment's name and MCP URL", async () => {
    await mount(APP);
    await click(".account-action");
    expect(writeText.mock.calls[0][0]).toBe(
      buildAiConnectionPrompt(AI, { kind: "account" }, "en"),
    );
    expect(writeText.mock.calls[0][0]).toContain(
      "- Ato environment: Example Ato",
    );
  });

  it("follows the UI language", async () => {
    await act(async () => {
      await setLocale("ja");
    });
    await mount(APP);
    await click(".account-action");
    expect(writeText.mock.calls[0][0]).toContain(
      "このAIセッションから、私のAto環境を利用できるようにしてください。",
    );
    expect(host.querySelector(".ai-prompt-toast")?.textContent).toBe(
      "コピーしました。使っているAIに貼り付けてください",
    );
  });
});
