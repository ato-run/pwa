// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { act } from "react";

vi.mock("../auth/turnstile", () => ({
  TURNSTILE_ACTION_EMAIL_OTP_SEND: "email_otp_send",
  isTurnstileConfigured: vi.fn(() => true),
  turnstileSiteKey: vi.fn(() => "test-site-key"),
  loadTurnstileScript: vi.fn(() => Promise.resolve()),
}));
vi.mock("../auth/emailOtp", () => ({
  sendEmailOtp: vi.fn(),
  verifyEmailOtp: vi.fn(),
}));

import EmailOtpForm from "./EmailOtpForm";
import { isTurnstileConfigured } from "../auth/turnstile";
import { sendEmailOtp, verifyEmailOtp } from "../auth/emailOtp";
import { setLocale } from "@/i18n/locale";

const configuredMock = isTurnstileConfigured as ReturnType<typeof vi.fn>;
const sendMock = sendEmailOtp as ReturnType<typeof vi.fn>;
const verifyMock = verifyEmailOtp as ReturnType<typeof vi.fn>;

let container: HTMLDivElement;
let root: Root | null = null;
let turnstileCallback: ((t: string) => void) | null = null;

beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  configuredMock.mockReturnValue(true);
  sendMock.mockReset();
  verifyMock.mockReset();
  turnstileCallback = null;
  window.turnstile = {
    render: (_el, opts) => {
      turnstileCallback = opts.callback ?? null;
      opts.callback?.("tk-1");
      return "widget-1";
    },
    reset: () => turnstileCallback?.("tk-2"),
    remove: () => {},
    getResponse: () => undefined,
  };
});

afterEach(async () => {
  act(() => root?.unmount());
  await setLocale("en", false);
  container.remove();
  delete (window as { turnstile?: unknown }).turnstile;
  vi.restoreAllMocks();
});

async function flush() {
  for (let i = 0; i < 6; i += 1) {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
  }
}

async function mount(context: "login" | "activation" = "login", onSignedIn = vi.fn()) {
  await act(async () => {
    root = createRoot(container);
    root.render(createElement(EmailOtpForm, { context, onSignedIn }));
  });
  await flush();
  return onSignedIn;
}

const emailInput = () => container.querySelector<HTMLInputElement>("#auth-otp-email");
const codeInput = () => container.querySelector<HTMLInputElement>("#auth-otp-code");
const sendButton = () =>
  Array.from(container.querySelectorAll("button")).find(
    (b) => b.textContent === "Continue" || b.textContent === "Sending…",
  );

function typeInto(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(
    window.HTMLInputElement.prototype,
    "value",
  )!.set!;
  setter.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

describe("EmailOtpForm", () => {
  it("shows an unavailable notice when Turnstile is not configured", async () => {
    configuredMock.mockReturnValue(false);
    await mount();
    expect(container.textContent).toContain("Email sign-in is unavailable");
    expect(emailInput()).toBeNull();
  });

  it("renders the email step with an email-typed, autocompleting input", async () => {
    await mount();
    const input = emailInput();
    expect(input).toBeTruthy();
    expect(input?.getAttribute("type")).toBe("email");
    expect(input?.getAttribute("autocomplete")).toBe("email");
  });

  it("shows the activation framing in an activation context", async () => {
    await mount("activation");
    expect(container.textContent).toContain("code to the invited address");
  });

  it.each(["login", "activation"] as const)("localizes the %s notice and default action without sending email", async (context) => {
    await setLocale("ja", false);
    await mount(context);
    expect(container.querySelector(".auth-otp-framing")?.textContent).toContain("アカウントの有無にかかわらず");
    expect(container.textContent).not.toContain("We'll send");
    expect(container.querySelector('button[type="submit"]')?.textContent).toBe("続ける");
    expect(sendMock).not.toHaveBeenCalled();
  });

  it("send → code step exposes a one-time-code input and the enumeration-safe notice", async () => {
    sendMock.mockResolvedValue({ ok: true });
    await mount();
    await act(async () => {
      typeInto(emailInput()!, "user@example.com");
    });
    // Turnstile token already delivered by the stub on render.
    await act(async () => {
      sendButton()!.click();
    });
    await flush();

    expect(sendMock).toHaveBeenCalledWith({ email: "user@example.com", turnstileToken: "tk-1" });
    const code = codeInput();
    expect(code).toBeTruthy();
    expect(code?.getAttribute("autocomplete")).toBe("one-time-code");
    expect(code?.getAttribute("inputmode")).toBe("numeric");
    expect(code?.getAttribute("maxlength")).toBe("6");
    expect(container.textContent).toContain("We sent a 6-digit code to");
  });

  it("the code input strips non-digits and caps at 6 (paste)", async () => {
    sendMock.mockResolvedValue({ ok: true });
    await mount();
    await act(async () => {
      typeInto(emailInput()!, "user@example.com");
    });
    await act(async () => {
      sendButton()!.click();
    });
    await flush();
    await act(async () => {
      typeInto(codeInput()!, "12 34-56 78");
    });
    expect(codeInput()?.value).toBe("123456");
  });

  it("surfaces a generic error when the code is wrong", async () => {
    sendMock.mockResolvedValue({ ok: true });
    verifyMock.mockResolvedValue({ ok: false, reason: "invalid", message: "コードが正しくありません。もう一度確認してください。" });
    const onSignedIn = await mount("login");
    await act(async () => {
      typeInto(emailInput()!, "user@example.com");
    });
    await act(async () => {
      sendButton()!.click();
    });
    await flush();
    await act(async () => {
      typeInto(codeInput()!, "000000");
    });
    await act(async () => {
      container.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    await flush();
    expect(container.textContent).toContain("コードが正しくありません");
    expect(onSignedIn).not.toHaveBeenCalled();
  });

  it("calls onSignedIn with the session on a correct code", async () => {
    sendMock.mockResolvedValue({ ok: true });
    const session = { user: { id: "u1", email: "user@example.com" }, expiresAt: null };
    verifyMock.mockResolvedValue({ ok: true, session });
    const onSignedIn = await mount("login");
    await act(async () => {
      typeInto(emailInput()!, "user@example.com");
    });
    await act(async () => {
      sendButton()!.click();
    });
    await flush();
    await act(async () => {
      typeInto(codeInput()!, "654321");
    });
    await act(async () => {
      container.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    await flush();
    expect(onSignedIn).toHaveBeenCalledWith(session);
  });

  it("says why the send button is disabled instead of leaving it dead", async () => {
    await mount();
    expect(container.querySelector(".auth-otp-hint")?.textContent).toBe(
      "Enter your email to continue.",
    );
    expect(sendButton()?.hasAttribute("disabled")).toBe(true);

    await act(async () => {
      typeInto(emailInput()!, "user@example");
    });
    expect(container.querySelector(".auth-otp-hint")?.textContent).toBe(
      "Enter a valid email address.",
    );

    await act(async () => {
      typeInto(emailInput()!, "user@example.com");
    });
    expect(container.querySelector(".auth-otp-hint")).toBeNull();
  });

  it("explains the bot check when only the Turnstile token is missing", async () => {
    // The stub hands out a token on render; drop it to model a challenge that
    // has not solved yet.
    window.turnstile = {
      render: (_el, opts) => {
        turnstileCallback = opts.callback ?? null;
        return "widget-1";
      },
      reset: () => {},
      remove: () => {},
      getResponse: () => undefined,
    };
    await mount();
    await act(async () => {
      typeInto(emailInput()!, "user@example.com");
    });
    expect(container.querySelector(".auth-otp-hint")?.textContent).toBe(
      "Complete the bot check to continue.",
    );
  });

  it("takes the clipped Turnstile on the code step out of the tab order", async () => {
    sendMock.mockResolvedValue({ ok: true });
    await mount();
    await act(async () => {
      typeInto(emailInput()!, "user@example.com");
    });
    await act(async () => {
      sendButton()!.click();
    });
    await flush();

    const hidden = container.querySelector(".auth-otp-turnstile--hidden") as HTMLElement;
    expect(hidden.getAttribute("aria-hidden")).toBe("true");
    // Clipping kept the iframe focusable: Tab landed nowhere visible.
    expect(hidden.hasAttribute("inert")).toBe(true);
  });
});
