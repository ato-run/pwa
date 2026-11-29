// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { act } from "react";

vi.mock("./emailOtp", () => ({
  sendEmailOtp: vi.fn(),
  verifyEmailOtp: vi.fn(),
}));

import { sendEmailOtp, verifyEmailOtp } from "./emailOtp";
import { useEmailOtp, type UseEmailOtpResult } from "./useEmailOtp";
import type { AccountSession } from "./accountTypes";

const sendMock = sendEmailOtp as ReturnType<typeof vi.fn>;
const verifyMock = verifyEmailOtp as ReturnType<typeof vi.fn>;

let latest: UseEmailOtpResult;
let signedInWith: AccountSession | null;

function onSignedIn(session: AccountSession) {
  signedInWith = session;
}
function Harness() {
  latest = useEmailOtp(onSignedIn);
  return null;
}
function ChallengeFreeHarness() {
  latest = useEmailOtp(onSignedIn, { requireChallenge: false, ttlSeconds: 600 });
  return null;
}

let container: HTMLDivElement;
let root: Root | null = null;

async function mount() {
  await act(async () => {
    root = createRoot(container);
    root.render(createElement(Harness));
  });
}

async function mountChallengeFree() {
  await act(async () => {
    root = createRoot(container);
    root.render(createElement(ChallengeFreeHarness));
  });
}

/** Flush microtasks (mocked send/verify resolve synchronously). */
async function flush() {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
  });
}

beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  sendMock.mockReset();
  verifyMock.mockReset();
  signedInWith = null;
});

afterEach(() => {
  act(() => {
    root?.unmount();
  });
  container.remove();
  vi.useRealTimers();
});

async function reachCodeStep() {
  sendMock.mockResolvedValue({ ok: true });
  await act(async () => {
    latest.setEmail("user@example.com");
  });
  await act(async () => {
    latest.onTurnstileToken("tk-1");
  });
  expect(latest.canSend).toBe(true);
  await act(async () => {
    latest.send();
  });
  await flush();
}

describe("useEmailOtp state machine", () => {
  it("send success advances to the code step with an enumeration-safe notice", async () => {
    await mount();
    await reachCodeStep();
    expect(latest.step).toBe("code");
    expect(latest.notice).toContain("whether or not an account exists");
    expect(latest.sending).toBe(false);
    expect(sendMock).toHaveBeenCalledWith({ email: "user@example.com", turnstileToken: "tk-1" });
  });

  it("an unknown_email send stays on the address step, keeps the address and starts no countdown", async () => {
    await mount();
    sendMock.mockResolvedValue({
      ok: false,
      reason: "unknown_email",
      message: "No account uses this email address. Check the address and try again.",
    });
    await act(async () => {
      latest.setEmail("nobody@example.com");
    });
    await act(async () => {
      latest.onTurnstileToken("tk-1");
    });
    expect(latest.canSend).toBe(true);
    await act(async () => {
      latest.send();
    });
    await flush();
    expect(latest.step).toBe("email");
    expect(latest.email).toBe("nobody@example.com");
    expect(latest.notice).toBeNull();
    expect(latest.secondsUntilExpiry).toBe(0);
    expect(latest.sending).toBe(false);
    expect(latest.error).toBe("No account uses this email address. Check the address and try again.");
    // The address is still editable and doing so clears the reason.
    await act(async () => {
      latest.setEmail("other@example.com");
    });
    expect(latest.error).toBeNull();
    expect(latest.step).toBe("email");
  });

  it("a Turnstile-failed send stays on the email step, shows an error, and resets the widget", async () => {
    await mount();
    sendMock.mockResolvedValue({ ok: false, reason: "turnstile", message: "確認に失敗しました。" });
    await act(async () => {
      latest.setEmail("user@example.com");
    });
    await act(async () => {
      latest.onTurnstileToken("tk-1");
    });
    const beforeReset = latest.turnstileResetSignal;
    await act(async () => {
      latest.send();
    });
    await flush();
    expect(latest.step).toBe("email");
    expect(latest.error).toContain("確認に失敗");
    // token spent + widget reset requested → send disabled until a fresh token.
    expect(latest.turnstileToken).toBeNull();
    expect(latest.turnstileResetSignal).toBe(beforeReset + 1);
    expect(latest.canSend).toBe(false);
  });

  it("a Turnstile expiry clears the token so a send can't fire", async () => {
    await mount();
    await act(async () => {
      latest.setEmail("user@example.com");
    });
    await act(async () => {
      latest.onTurnstileToken("tk-1");
    });
    expect(latest.canSend).toBe(true);
    await act(async () => {
      latest.onTurnstileExpire();
    });
    expect(latest.turnstileToken).toBeNull();
    expect(latest.canSend).toBe(false);
  });

  it("an invalid OTP surfaces a generic error and keeps the code step", async () => {
    await mount();
    await reachCodeStep();
    verifyMock.mockResolvedValue({ ok: false, reason: "invalid", message: "コードが正しくありません。" });
    await act(async () => {
      latest.setCode("000000");
    });
    await act(async () => {
      latest.verify();
    });
    await flush();
    expect(latest.step).toBe("code");
    expect(latest.error).toContain("正しくありません");
    expect(signedInWith).toBeNull();
  });

  it("an exhausted-attempts OTP clears the entered code", async () => {
    await mount();
    await reachCodeStep();
    verifyMock.mockResolvedValue({
      ok: false,
      reason: "too_many_attempts",
      message: "試行回数が上限に達しました。",
    });
    await act(async () => {
      latest.setCode("111111");
    });
    await act(async () => {
      latest.verify();
    });
    await flush();
    expect(latest.error).toContain("上限");
    expect(latest.code).toBe("");
  });

  it("a correct OTP calls onSignedIn with the session", async () => {
    await mount();
    await reachCodeStep();
    const session: AccountSession = { user: { id: "u1", email: "user@example.com" }, expiresAt: null };
    verifyMock.mockResolvedValue({ ok: true, session });
    await act(async () => {
      latest.setCode("654321");
    });
    await act(async () => {
      latest.verify();
    });
    await flush();
    expect(signedInWith).toEqual(session);
  });

  it("setCode keeps only digits and caps at 6 (paste tolerance)", async () => {
    await mount();
    await act(async () => {
      latest.setCode("12 34-56 78");
    });
    expect(latest.code).toBe("123456");
  });

  it("resend is cooldown-gated, then fires a second send", async () => {
    vi.useFakeTimers();
    await mount();
    await reachCodeStep();
    // Immediately after a send, resend is on cooldown.
    expect(latest.canResend).toBe(false);
    expect(latest.secondsUntilResend).toBeGreaterThan(0);

    // The widget delivers a fresh token after the post-send reset.
    await act(async () => {
      latest.onTurnstileToken("tk-2");
    });
    // Advance past the cooldown; the per-second tick recomputes the gate.
    await act(async () => {
      vi.advanceTimersByTime(31_000);
    });
    expect(latest.secondsUntilResend).toBe(0);
    expect(latest.canResend).toBe(true);

    sendMock.mockResolvedValue({ ok: true });
    await act(async () => {
      latest.resend();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(sendMock).toHaveBeenCalledTimes(2);
    expect(sendMock).toHaveBeenLastCalledWith({ email: "user@example.com", turnstileToken: "tk-2" });
  });

  it("an unknown_email resend returns to the address step instead of a dead code step", async () => {
    vi.useFakeTimers();
    await mount();
    await reachCodeStep();
    await act(async () => {
      latest.onTurnstileToken("tk-2");
    });
    await act(async () => {
      vi.advanceTimersByTime(31_000);
    });
    expect(latest.canResend).toBe(true);
    sendMock.mockResolvedValue({
      ok: false,
      reason: "unknown_email",
      message: "No account uses this email address. Check the address and try again.",
    });
    await act(async () => {
      latest.resend();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(latest.step).toBe("email");
    expect(latest.secondsUntilExpiry).toBe(0);
    expect(latest.notice).toBeNull();
    expect(latest.error).toContain("No account uses this email address");
  });

  it("counts down the OTP expiry to zero", async () => {
    vi.useFakeTimers();
    await mount();
    await reachCodeStep();
    expect(latest.secondsUntilExpiry).toBeGreaterThan(290);
    await act(async () => {
      vi.advanceTimersByTime(300_000);
    });
    expect(latest.secondsUntilExpiry).toBe(0);
  });

  it("can send without a challenge token when requireChallenge is false", async () => {
    sendMock.mockResolvedValue({ ok: true });
    await mountChallengeFree();
    await act(async () => {
      latest.setEmail("user@example.com");
    });
    expect(latest.turnstileToken).toBeNull();
    expect(latest.canSend).toBe(true);
    await act(async () => {
      latest.send();
    });
    await flush();
    expect(sendMock).toHaveBeenCalledWith({ email: "user@example.com" });
    expect(latest.step).toBe("code");
  });

  it("starts the OTP expiry countdown from ttlSeconds", async () => {
    vi.useFakeTimers();
    sendMock.mockResolvedValue({ ok: true });
    await mountChallengeFree();
    await act(async () => {
      latest.setEmail("user@example.com");
    });
    await act(async () => {
      latest.send();
    });
    await flush();
    expect(latest.secondsUntilExpiry).toBe(600);
  });
});

describe("interrupted OTP work", () => {
  it("releases busy state after session lookup throws", async () => {
    await mount();
    await reachCodeStep();
    verifyMock.mockRejectedValue(new Error("session endpoint offline"));
    await act(async () => { latest.setCode("123456"); });
    await act(async () => { latest.verify(); });
    await flush();
    expect(latest.verifying).toBe(false);
    expect(latest.error).toContain("Could not finish signing in");
    expect(signedInWith).toBeNull();
  });
  it("ignores verification after back and prevents duplicate verification", async () => {
    await mount();
    await reachCodeStep();
    let resolve!: (value: unknown) => void;
    verifyMock.mockReturnValue(new Promise(r => { resolve = r; }));
    await act(async () => { latest.setCode("123456"); });
    await act(async () => { latest.verify(); latest.verify(); });
    expect(verifyMock).toHaveBeenCalledOnce();
    await act(async () => { latest.backToEmail(); });
    await act(async () => { resolve({ ok: true, session: { user: { id: "late" } } }); });
    expect(latest.step).toBe("email");
    expect(latest.verifying).toBe(false);
    expect(signedInWith).toBeNull();
  });
});
