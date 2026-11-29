// @vitest-environment jsdom
//
// The shell's session-expired challenge, with the REAL AccountSignIn (passkey
// first, email code when a passkey is unavailable) and the real recovery
// coordinator. Only the network edges are mocked.
import { afterEach, beforeEach, describe, expect, it, vi, beforeAll } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";

vi.mock("../auth/passkey", () => ({ signInWithPasskey: vi.fn(), addPasskey: vi.fn() }));
vi.mock("../auth/passkeySupport", () => ({
  supportsPasskeys: vi.fn(() => true),
  supportsConditionalPasskeys: vi.fn(async () => false),
}));
vi.mock("../api/loginMethodsClient", () => ({ fetchLoginMethods: vi.fn(async () => []) }));
vi.mock("../auth/emailOtp", () => ({ sendEmailOtp: vi.fn(), verifyEmailOtp: vi.fn() }));
vi.mock("../auth/turnstile", () => ({
  TURNSTILE_ACTION_EMAIL_OTP_SEND: "email_otp_send",
  isTurnstileConfigured: vi.fn(() => true),
  turnstileSiteKey: vi.fn(() => "test-site-key"),
  loadTurnstileScript: vi.fn(() => Promise.resolve()),
}));
vi.mock("../auth/accountSession", () => ({ fetchAccountSession: vi.fn(async () => null) }));

import AuthRecoveryDialog from "./AuthRecoveryDialog";
import { signInWithPasskey } from "../auth/passkey";
import { supportsPasskeys } from "../auth/passkeySupport";
import {
  getAuthRecoveryView,
  noteAuthRecoveryAccountState,
  registerAuthRecoveryAccount,
  requestAuthRecovery,
  resetAuthRecoveryForTests,
} from "../auth/authRecovery";
import type { AccountAuthState } from "../auth/accountTypes";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const signedIn: AccountAuthState = { status: "signed_in", session: { user: { id: "u1" } } };
let container: HTMLDivElement;
let root: Root;
let commit: ReturnType<typeof vi.fn>;

async function flush() {
  for (let i = 0; i < 6; i += 1) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
}

function button(text: string): HTMLButtonElement | undefined {
  return Array.from(document.querySelectorAll("button")).find((b) =>
    b.textContent?.includes(text),
  );
}

beforeEach(async () => {
  window.turnstile = {
    render: (_el, opts) => {
      opts.callback?.("tk-1");
      return "widget-1";
    },
    reset: () => {},
    remove: () => {},
    getResponse: () => undefined,
  };
  vi.mocked(supportsPasskeys).mockReturnValue(true);
  vi.mocked(signInWithPasskey).mockReset();
  resetAuthRecoveryForTests({
    fetchServerState: async () => "expired",
    fetchSession: async () => null,
    createChannel: () => null,
  });
  commit = vi.fn();
  registerAuthRecoveryAccount(commit);
  noteAuthRecoveryAccountState(signedIn);
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => {
    root.render(
      createElement(
        "div",
        null,
        // Stands in for the framed App the person was using.
        createElement("input", { id: "app-context", defaultValue: "lunch 1200" }),
        createElement(AuthRecoveryDialog),
      ),
    );
  });
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  resetAuthRecoveryForTests();
  delete (window as { turnstile?: unknown }).turnstile;
});

// The sign-in form is a lazy chunk; load it once so a flush can render it.
beforeAll(async () => {
  await import("./AccountSignIn");
});

describe("AuthRecoveryDialog", () => {
  it("recovers in place with a passkey and keeps the screen underneath", async () => {
    const appContext = document.getElementById("app-context");
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    const outcome = requestAuthRecovery("frame");
    await flush();
    expect(document.querySelector('[role="dialog"]')?.textContent).toContain(
      "Your session expired",
    );
    vi.mocked(signInWithPasskey).mockResolvedValue({ ok: true, value: signedIn.session });
    await act(async () => button("Continue with passkey")!.click());
    await flush();
    expect(await outcome).toBe("recovered");
    expect(commit).toHaveBeenCalledTimes(1);
    expect(commit).toHaveBeenCalledWith(signedIn);
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(getAuthRecoveryView()).toEqual({ kind: "idle" });
    // Same node, same value: nothing was remounted or reloaded.
    expect(document.getElementById("app-context")).toBe(appContext);
    expect((appContext as HTMLInputElement).value).toBe("lunch 1200");
  });

  it("prevents a second ceremony while the passkey prompt is open", async () => {
    void requestAuthRecovery("frame");
    await flush();
    vi.mocked(signInWithPasskey).mockReturnValue(new Promise(() => {}));
    await act(async () => button("Continue with passkey")!.click());
    const waiting = button("Waiting for passkey");
    expect(waiting?.disabled).toBe(true);
    await act(async () => waiting!.click());
    expect(signInWithPasskey).toHaveBeenCalledTimes(1);
  });

  it("falls back to the email code when passkeys are unavailable", async () => {
    vi.mocked(supportsPasskeys).mockReturnValue(false);
    void requestAuthRecovery("frame");
    await flush();
    expect(button("Continue with passkey")).toBeUndefined();
    expect(document.body.textContent).toContain("does not support passkeys");
    expect(document.querySelector("#auth-otp-email")).not.toBeNull();
  });

  it("closes on Back and reports the challenge as cancelled", async () => {
    const outcome = requestAuthRecovery("frame");
    await flush();
    await act(async () => button("Back")!.click());
    expect(await outcome).toBe("cancelled");
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(commit).not.toHaveBeenCalled();
  });

  it("closes on Escape, locks background scroll, and returns focus", async () => {
    const trigger = document.getElementById("app-context") as HTMLInputElement;
    trigger.focus();
    const outcome = requestAuthRecovery("frame");
    await flush();
    // The reason lives inside the sign-in card, not over the app header.
    expect(document.querySelector(".auth-card #auth-recovery-status")).not.toBeNull();
    expect(document.body.style.overflow).toBe("hidden");
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 80));
    });
    // Focus lands on a real control inside the card (the language select is
    // first in DOM order), never on the invisible dialog container.
    expect(document.activeElement?.closest(".auth-card")).not.toBeNull();
    await act(async () => {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    });
    await flush();
    expect(await outcome).toBe("cancelled");
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(document.body.style.overflow).not.toBe("hidden");
    expect(document.activeElement).toBe(trigger);
    expect(commit).not.toHaveBeenCalled();
  });
});
