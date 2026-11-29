/** How a Runner, its runs and its capabilities read on screen. */
import type {
  RunnerDevice,
  RunnerRun,
  RunnerUsage,
} from "@/api/runnersClient";
import { t } from "@/i18n/locale";

/**
 * The device's own name.
 *
 * An enrolling device reports the generic `Connected Runner (<code>)`; the
 * code inside it is the name a person recognises (the host they installed it
 * on). Anything else is the name the device reported and is shown whole.
 */
const GENERIC_RUNNER_NAME = /^Connected Runner\s*\(([^()]*)\)$/;

export function runnerName(displayName: string): string {
  const inner = GENERIC_RUNNER_NAME.exec(displayName.trim())?.[1]?.trim();
  return inner ? inner : displayName;
}

/** `linux` → `Linux`; a machine value such as `x86_64` stays as it is. */
export function platformLabel(value: string | null | undefined): string {
  if (!value) return "";
  return /^[a-z]+$/.test(value)
    ? value.charAt(0).toUpperCase() + value.slice(1)
    : value;
}

/** The second line of a Runner row: its platform, then how it is reached. */
export function platformLine(
  runner: Pick<RunnerDevice, "os" | "arch">,
  surface: RunnerUsage["surface"] | undefined,
): string {
  return [
    platformLabel(runner.os),
    platformLabel(runner.arch),
    reachabilityLabel(surface),
  ]
    .filter(Boolean)
    .join(" · ");
}

/** Coarse reachability the API derives from the Runner's base URL. */
export function reachabilityLabel(
  surface: RunnerUsage["surface"] | undefined,
): string | null {
  if (surface === "local") return t("Local");
  if (surface === "remote") return t("Remote");
  return null;
}

export function runnerKindLabel(kind: RunnerDevice["kind"]): string {
  switch (kind) {
    case "desktop_companion":
      return t("Desktop Companion");
    case "hosted_runner":
      return t("Hosted Runner");
    default:
      return t("Connected Runner");
  }
}

/** A relative "last seen", or explicit words when the Runner never reported. */
export function lastSeenLabel(iso: string | null): string {
  if (!iso) return t("Never seen");
  const seen = Date.parse(iso);
  if (Number.isNaN(seen)) return iso;
  const deltaSec = Math.max(0, Math.round((Date.now() - seen) / 1000));
  if (deltaSec < 60) return t("{{value0}}s ago", { value0: deltaSec });
  if (deltaSec < 3600)
    return t("{{value0}}m ago", { value0: Math.round(deltaSec / 60) });
  if (deltaSec < 86400)
    return t("{{value0}}h ago", { value0: Math.round(deltaSec / 3600) });
  return t("{{value0}}d ago", { value0: Math.round(deltaSec / 86400) });
}

export function runStateLabel(state: RunnerRun["state"]): string {
  switch (state) {
    case "starting":
      return t("Starting up");
    case "stopping":
      return t("Stopping");
    default:
      return t("Running now");
  }
}

/** The Instance's policy as words; null is "not set", never a guessed value. */
export function runPolicyLabel(
  policy: RunnerRun["runtime_policy"],
): string | null {
  switch (policy) {
    case "always_on":
      return t("Always running");
    case "on_demand":
      return t("Starts when needed");
    default:
      return null;
  }
}

export interface CapabilityGroup {
  /** The part of every capability string before its `=`. */
  name: string;
  /** The raw values, in the order the Runner reported them. */
  values: string[];
}

/**
 * Group capabilities by the key before `=`.
 *
 * A capability without `=` is shown whole under a translated "Other": the
 * Runner's own vocabulary is data, and this screen is the one place it is
 * shown as reported.
 */
export function groupCapabilities(
  capabilities: readonly string[],
): CapabilityGroup[] {
  const groups = new Map<string, string[]>();
  for (const capability of capabilities) {
    const at = capability.indexOf("=");
    const name = at > 0 ? capability.slice(0, at) : t("Other");
    const value = at > 0 ? capability.slice(at + 1) : capability;
    const existing = groups.get(name);
    if (existing) existing.push(value);
    else groups.set(name, [value]);
  }
  return [...groups.entries()].map(([name, values]) => ({ name, values }));
}
