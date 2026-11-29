import type { OperatorActor, OperatorActivity } from "@/components/personal-apps/types";

/** Same activity timeout used by the existing realtime activity lane. */
export const OPERATOR_ACTIVITY_TTL_MS = 20_000;

export type ActiveOperatorActivity = {
  actor: OperatorActor;
  lastAppliedAt: number;
  runSeq?: number;
};

export type ActiveOperatorsByActorId = Map<string, ActiveOperatorActivity>;

export function shouldShowActor(
  actor: OperatorActor,
  currentPrincipalId: string,
): boolean {
  if (actor.kind === "agent") return true;
  return actor.principalId !== currentPrincipalId;
}

export function applyOperatorActivities(
  current: ActiveOperatorsByActorId,
  activities: OperatorActivity[],
): ActiveOperatorsByActorId {
  const next = new Map(current);
  for (const activity of activities) {
    const previous = next.get(activity.actor.actorId);
    if (
      previous &&
      (previous.lastAppliedAt > activity.last_applied_at ||
        (previous.lastAppliedAt === activity.last_applied_at &&
          (previous.runSeq ?? 0) >= (activity.run_seq ?? 0)))
    ) {
      continue;
    }
    next.set(activity.actor.actorId, {
      actor: activity.actor,
      lastAppliedAt: activity.last_applied_at,
      runSeq: activity.run_seq,
    });
  }
  return next;
}

export function expireOperatorActivities(
  current: ActiveOperatorsByActorId,
  now: number,
  ttlMs = OPERATOR_ACTIVITY_TTL_MS,
): ActiveOperatorsByActorId {
  const next = new Map<string, ActiveOperatorActivity>();
  for (const [actorId, activity] of current) {
    if (now - activity.lastAppliedAt <= ttlMs) {
      next.set(actorId, activity);
    }
  }
  return next;
}

export function visibleOperatorActivities(
  current: ActiveOperatorsByActorId,
  currentPrincipalId: string,
  now = Date.now(),
): ActiveOperatorActivity[] {
  return Array.from(expireOperatorActivities(current, now).values())
    .filter((activity) => shouldShowActor(activity.actor, currentPrincipalId))
    .sort((left, right) => right.lastAppliedAt - left.lastAppliedAt);
}
