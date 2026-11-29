// @vitest-environment jsdom
import { act } from "react";
import { createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";

import OperatorAvatars from "@/components/personal-apps/OperatorAvatars";
import type { OperatorActor } from "@/components/personal-apps/types";

let root: Root | null = null;
let container: HTMLDivElement | null = null;

afterEach(() => {
  act(() => root?.unmount());
  root = null;
  container?.remove();
  container = null;
});

describe("operator badge icons", () => {
  it("uses account avatars for humans and bundled marks for every MCP kind", () => {
    const actors: OperatorActor[] = [
      {
        kind: "human",
        actorId: "human-bob",
        principalId: "bob",
        displayName: "Bob",
        avatarUrl: "https://example.test/bob.png",
      },
      {
        kind: "agent",
        actorId: "chatgpt",
        source: "mcp",
        clientKind: "chatgpt",
        displayName: "ChatGPT",
      },
      {
        kind: "agent",
        actorId: "claude",
        source: "mcp",
        clientKind: "claude",
        displayName: "Claude Code",
      },
      {
        kind: "agent",
        actorId: "opencode",
        source: "mcp",
        clientKind: "opencode",
        displayName: "OpenCode",
      },
      {
        kind: "agent",
        actorId: "unknown",
        source: "mcp",
        clientKind: "unknown",
        displayName: "MCP client",
      },
    ];
    container = document.createElement("div");
    document.body.appendChild(container);
    act(() => {
      root = createRoot(container!);
      root.render(
        createElement(OperatorAvatars, {
          activities: actors.map((actor) => ({ actor })),
        }),
      );
    });

    expect(container.querySelector("img")?.getAttribute("src")).toBe(
      "https://example.test/bob.png",
    );
    expect(
      Array.from(container.querySelectorAll("[data-operator-icon]")).map(
        (node) => node.getAttribute("data-operator-icon"),
      ),
    ).toEqual(["chatgpt", "claude"]);
    for (const actor of actors.slice(3)) {
      if (actor.kind !== "agent") continue;
      act(() => {
        root!.render(
          createElement(OperatorAvatars, {
            activities: [{ actor }],
          }),
        );
      });
      expect(
        container.querySelector(
          '[data-operator-icon="' + actor.clientKind + '"]',
        ),
      ).toBeTruthy();
    }
    expect(container.textContent).not.toContain("https://example.test");
  });
});
