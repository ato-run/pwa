// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { useEmailOtp } from "../../auth/useEmailOtp";
import EmailOtpFields from "./EmailOtpFields";

vi.mock("../../auth/emailOtp", () => ({
  sendEmailOtp: vi.fn(),
  verifyEmailOtp: vi.fn(),
}));

import { sendEmailOtp } from "../../auth/emailOtp";

const sendMock = sendEmailOtp as ReturnType<typeof vi.fn>;

const CHALLENGE_WRAPPER_CLASS = "auth-otp-turn" + "stile";

let container: HTMLDivElement;
let root: Root | null = null;

beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  sendMock.mockReset();
});

afterEach(() => {
  act(() => root?.unmount());
  root = null;
  container.remove();
  vi.restoreAllMocks();
});

async function flush() {
  for (let i = 0; i < 6; i += 1) {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
  }
}

function Harness() {
  const flow = useEmailOtp(() => {}, { requireChallenge: false });
  return <EmailOtpFields flow={flow} context="login" />;
}

async function mount() {
  await act(async () => {
    root = createRoot(container);
    root.render(<Harness />);
  });
  await flush();
}

function typeInto(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(
    window.HTMLInputElement.prototype,
    "value",
  )!.set!;
  setter.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

const emailInput = () => container.querySelector<HTMLInputElement>("#auth-otp-email");
const codeInput = () => container.querySelector<HTMLInputElement>("#auth-otp-code");
const sendButton = () => container.querySelector<HTMLButtonElement>('button[type="submit"]');
const framing = () => container.querySelector(".auth-otp-framing");

async function submit() {
  await act(async () => {
    container.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  });
  await flush();
}

describe("EmailOtpFields", () => {
  it("renders no challenge wrapper and enables send for a valid email", async () => {
    await mount();

    expect(container.querySelector(`.${CHALLENGE_WRAPPER_CLASS}`)).toBeNull();
    expect(sendButton()?.disabled).toBe(true);

    await act(async () => {
      typeInto(emailInput()!, "user@example.com");
    });
    await flush();

    expect(container.querySelector(`.${CHALLENGE_WRAPPER_CLASS}`)).toBeNull();
    expect(sendButton()?.disabled).toBe(false);
  });

  it("keeps the hosted enumeration-safe description unless a screen overrides it", async () => {
    await mount();
    expect(framing()?.textContent).toBe("We'll send a 6-digit code to your email. You see the same message whether or not an account exists.");
  });

  it("shows an unknown_email reason under the email field and never opens the code step", async () => {
    sendMock.mockResolvedValue({
      ok: false,
      reason: "unknown_email",
      message: "No account uses this email address. Check the address and try again.",
    });
    await mount();
    await act(async () => {
      typeInto(emailInput()!, "nobody@example.com");
    });
    await flush();
    await submit();

    expect(container.querySelector('[role="alert"]')?.textContent).toBe("No account uses this email address. Check the address and try again.");
    expect(codeInput()).toBeNull();
    expect(emailInput()?.value).toBe("nobody@example.com");

    // Editing the address is the way out of the failure.
    await act(async () => {
      typeInto(emailInput()!, "other@example.com");
    });
    await flush();
    expect(container.querySelector('[role="alert"]')).toBeNull();
    expect(codeInput()).toBeNull();
  });

  it("a successful send (hosted answers success for any address) still opens the code step", async () => {
    sendMock.mockResolvedValue({ ok: true });
    await mount();
    await act(async () => {
      typeInto(emailInput()!, "anyone@example.com");
    });
    await flush();
    await submit();

    expect(container.querySelector('[role="alert"]')).toBeNull();
    expect(codeInput()).not.toBeNull();
    expect(emailInput()).toBeNull();
  });
});
