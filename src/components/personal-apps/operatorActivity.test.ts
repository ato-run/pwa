import { describe, expect, it } from "vitest";

import {
  applyOperatorActivities,
  expireOperatorActivities,
  shouldShowActor,
  visibleOperatorActivities,
} from "@/components/personal-apps/operatorActivity";
import type { OperatorActor } from "@/components/personal-apps/types";

const human = (
  actorId: string,
  principalId: string,
  displayName = principalId,
): OperatorActor => ({
  kind: "human",
  actorId,
  principalId,
  displayName,
});

const agent = (
  actorId: string,
  clientKind: "chatgpt" | "claude" | "opencode" | "unknown",
): OperatorActor => ({
  kind: "agent",
  actorId,
  source: "mcp",
  clientKind,
  displayName: clientKind,
  ownerPrincipalId: "viewer",
});

function activity(actor: OperatorActor, at: number) {
  return { actor, last_applied_at: at, run_seq: at };
}

describe("My Apps operator activity", () => {
  it("hides only the viewer human and keeps a viewer-owned agent", () => {
    const self = human("human-self", "viewer");
    const other = human("human-other", "bob");
    const chatgpt = agent("agent-chatgpt", "chatgpt");
    const current = applyOperatorActivities(new Map(), [
      activity(self, 1),
      activity(other, 2),
      activity(chatgpt, 3),
    ]);

    expect(
      visibleOperatorActivities(current, "viewer", 3).map((item) => item.actor),
    ).toEqual([chatgpt, other]);
    expect(shouldShowActor(self, "viewer")).toBe(false);
    expect(shouldShowActor(chatgpt, "viewer")).toBe(true);
  });

  it("keeps another Actor when the viewer applies an operation", () => {
    const bob = human("human-bob", "bob");
    let current = applyOperatorActivities(new Map(), [activity(bob, 10)]);
    current = applyOperatorActivities(current, [
      activity(human("human-self", "viewer"), 11),
    ]);

    expect(current.has("human-bob")).toBe(true);
    expect(visibleOperatorActivities(current, "viewer", 11)).toHaveLength(1);
  });

  it("supports multiple agents and expires idle Actors at the shared TTL", () => {
    const current = applyOperatorActivities(new Map(), [
      activity(agent("claude-1", "claude"), 1_000),
      activity(agent("opencode-1", "opencode"), 1_001),
      activity(agent("unknown-1", "unknown"), 1_002),
    ]);

    expect(visibleOperatorActivities(current, "viewer", 1_002)).toHaveLength(3);
    expect(expireOperatorActivities(current, 21_003)).toEqual(new Map());
  });

  it("does not replace newer activity with an older response", () => {
    const bob = human("human-bob", "bob");
    const current = applyOperatorActivities(
      applyOperatorActivities(new Map(), [activity(bob, 20)]),
      [activity(bob, 10)],
    );
    expect(current.get("human-bob")?.lastAppliedAt).toBe(20);
  });
});
