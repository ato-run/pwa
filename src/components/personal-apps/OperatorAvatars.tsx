import type { OperatorActor } from "@/components/personal-apps/types";

const MAX_SHOWN = 3;

function initials(actor: Extract<OperatorActor, { kind: "human" }>): string {
  return (actor.displayName || "?").trim().charAt(0).toUpperCase() || "?";
}

function AgentMark({
  clientKind,
}: {
  clientKind: Extract<OperatorActor, { kind: "agent" }>["clientKind"];
}) {
  // These are trusted, bundled marks. No MCP/client-provided URL reaches the
  // DOM; adding another agent is a classifier + this fixed mapping only.
  const label =
    clientKind === "chatgpt"
      ? "ChatGPT"
      : clientKind === "claude"
        ? "Claude"
        : clientKind === "opencode"
          ? "OpenCode"
          : "AI";
  return (
    <svg
      className="app-operator-mark"
      viewBox="0 0 24 24"
      aria-hidden="true"
      data-operator-icon={clientKind}
    >
      {clientKind === "chatgpt" ? (
        <path d="M12 4.5a4 4 0 0 1 3.5 2 4 4 0 0 1 3.5 6 4 4 0 0 1-3.5 6 4 4 0 0 1-7 0 4 4 0 0 1-3.5-6 4 4 0 0 1 3.5-6 4 4 0 0 1 3.5-2Z" />
      ) : clientKind === "claude" ? (
        <path d="m12 3 7 9-7 9-7-9 7-9Z" />
      ) : clientKind === "opencode" ? (
        <path d="m9 8-4 4 4 4m6-8 4 4-4 4m-2-10-2 12" />
      ) : (
        <>
          <rect x="5" y="7" width="14" height="12" rx="3" />
          <path d="M9 12h.01M15 12h.01M12 3v4M8 22h8" />
        </>
      )}
      <title>{label}</title>
    </svg>
  );
}

export function operatorLabel(actor: OperatorActor): string {
  if (actor.kind === "agent") {
    return actor.displayName + " (" + actor.clientKind + ")";
  }
  return actor.displayName || "Account";
}

export default function OperatorAvatars({
  activities,
}: {
  activities: Array<{ actor: OperatorActor }>;
}) {
  if (activities.length === 0) return null;
  const shown = activities.slice(0, MAX_SHOWN);
  const overflow = activities.length - shown.length;
  return (
    <span
      className="app-operators"
      role="img"
      aria-label={
        String(activities.length) +
        " active operator" +
        (activities.length === 1 ? "" : "s")
      }
    >
      {shown.map(({ actor }) => (
        <span
          key={actor.actorId}
          className="app-operator-face"
          title={operatorLabel(actor)}
          data-actor-id={actor.actorId}
          data-actor-kind={actor.kind}
        >
          {actor.kind === "agent" ? (
            <AgentMark clientKind={actor.clientKind} />
          ) : actor.avatarUrl ? (
            <img src={actor.avatarUrl} alt="" />
          ) : (
            initials(actor)
          )}
        </span>
      ))}
      {overflow > 0 ? (
        <span className="app-operator-face app-operator-face--more">
          +{overflow}
        </span>
      ) : null}
    </span>
  );
}
