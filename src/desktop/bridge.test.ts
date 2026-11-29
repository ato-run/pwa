// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  desktopInfo,
  isDesktop,
  openAppUri,
  requestDesktopLaunch,
  runIntentUri,
  RUNNER_REGISTER_URI,
  RUNNER_START_URI,
  RUNNER_STOP_URI,
} from "./bridge";

afterEach(() => {
  delete (window as { __ATO_DESKTOP__?: unknown }).__ATO_DESKTOP__;
});

describe("desktop bridge", () => {
  it("detects desktop only when __ATO_DESKTOP__ is well-formed", () => {
    expect(isDesktop()).toBe(false);
    expect(desktopInfo()).toBeNull();

    (window as { __ATO_DESKTOP__?: unknown }).__ATO_DESKTOP__ = {
      version: "0.7.0",
      platform: "macos",
    };
    expect(isDesktop()).toBe(true);
    expect(desktopInfo()).toEqual({ version: "0.7.0", platform: "macos" });
  });

  it("treats a malformed marker as not-desktop", () => {
    (window as { __ATO_DESKTOP__?: unknown }).__ATO_DESKTOP__ = {
      platform: "macos",
    } as never;
    expect(isDesktop()).toBe(false);
  });

  it("builds runner intent URIs that match the desktop classifier", () => {
    expect(RUNNER_REGISTER_URI).toBe("ato://runner/register");
    expect(RUNNER_START_URI).toBe("ato://runner/start");
    expect(RUNNER_STOP_URI).toBe("ato://runner/stop");
  });

  it("encodes the open-app intent target", () => {
    expect(openAppUri("https://abc123.app.ato.run/")).toBe(
      "ato://open?handle=https%3A%2F%2Fabc123.app.ato.run%2F",
    );
    expect(openAppUri("capsule://community/hello-capsule")).toBe(
      "ato://open?handle=capsule%3A%2F%2Fcommunity%2Fhello-capsule",
    );
  });

  it("encodes run intent source + run_id", () => {
    expect(runIntentUri("community/hello-capsule")).toBe(
      "ato://run?source=community%2Fhello-capsule",
    );
    expect(runIntentUri("acme/chat", "run_123")).toBe(
      "ato://run?source=acme%2Fchat&run_id=run_123",
    );
  });
});

describe("requestDesktopLaunch (launch handoff IPC, plan §4)", () => {
  it("outside the desktop → not accepted (unavailable), never throws", async () => {
    await expect(requestDesktopLaunch("lnch_1", "a/b")).resolves.toEqual({
      accepted: false,
      reason: "unavailable",
    });
  });

  it("older desktop without launch() → not accepted (unavailable)", async () => {
    (window as { __ATO_DESKTOP__?: unknown }).__ATO_DESKTOP__ = {
      version: "0.7.0",
      platform: "macos",
    };
    await expect(requestDesktopLaunch("lnch_1")).resolves.toEqual({
      accepted: false,
      reason: "unavailable",
    });
  });

  it("accepted ack passes launch_id + capsule_ref ONLY (no app_url/token)", async () => {
    const launch = vi.fn().mockResolvedValue({ accepted: true });
    (window as { __ATO_DESKTOP__?: unknown }).__ATO_DESKTOP__ = {
      version: "0.8.0",
      platform: "macos",
      launch,
    };
    await expect(requestDesktopLaunch("lnch_1", "community/hello")).resolves.toEqual({
      accepted: true,
    });
    expect(launch).toHaveBeenCalledTimes(1);
    expect(launch).toHaveBeenCalledWith({
      launch_id: "lnch_1",
      capsule_ref: "community/hello",
    });
  });

  it("rejected ack surfaces the desktop's reason", async () => {
    (window as { __ATO_DESKTOP__?: unknown }).__ATO_DESKTOP__ = {
      version: "0.8.0",
      platform: "macos",
      launch: () => Promise.resolve({ accepted: false, reason: "busy" }),
    };
    await expect(requestDesktopLaunch("lnch_1")).resolves.toEqual({
      accepted: false,
      reason: "busy",
    });
  });

  it("throwing / rejecting handler → not accepted, never throws", async () => {
    (window as { __ATO_DESKTOP__?: unknown }).__ATO_DESKTOP__ = {
      version: "0.8.0",
      platform: "macos",
      launch: () => Promise.reject(new Error("ipc down")),
    };
    await expect(requestDesktopLaunch("lnch_1")).resolves.toEqual({
      accepted: false,
      reason: "ipc down",
    });
  });

  it("an ack that never resolves times out → not accepted (timeout)", async () => {
    (window as { __ATO_DESKTOP__?: unknown }).__ATO_DESKTOP__ = {
      version: "0.8.0",
      platform: "macos",
      launch: () => new Promise(() => {}), // hangs forever
    };
    await expect(requestDesktopLaunch("lnch_1", undefined, 10)).resolves.toEqual({
      accepted: false,
      reason: "timeout",
    });
  });
});
