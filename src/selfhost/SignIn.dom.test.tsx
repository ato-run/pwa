// @vitest-environment jsdom
import { act } from "react-dom/test-utils";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";

const client = vi.hoisted(() => ({
  signIn: { email: vi.fn(), emailOtp: vi.fn() },
  emailOtp: { sendVerificationOtp: vi.fn() },
}));
vi.mock("@/auth/accountAuthClient", () => ({ accountAuthClient: client }));
import SignIn from "./SignIn";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const host = document.createElement("div");
const root = createRoot(host);
const signedIn = vi.fn();
const fetchMock = vi.fn();
vi.stubGlobal("fetch", fetchMock);

const session = { user: { id: "u1", email: "owner@example.invalid" }, session: { expiresAt: null } };

type Reply = { ok: boolean; status?: number; json?: () => Promise<unknown> };
const json = (body: unknown): Reply => ({ ok: true, status: 200, json: async () => body });

/** Answers the method list, the session read and the POSTs the screen makes. */
function serve(options: { methods?: unknown; auto?: string[]; post?: (url: string) => Reply | Promise<Reply> }): void {
  fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url === "/v1/selfhost/auth") {
      return json(options.auto ? { methods: options.methods, auto: options.auto } : { methods: options.methods });
    }
    if (url.endsWith("/api/auth/get-session")) return json(session);
    if (init?.method === "POST") return options.post?.(url) ?? { ok: false, status: 500 };
    throw new Error(`Unexpected fetch: ${url}`);
  });
}

async function flush() {
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)); });
}

async function render(children = <SignIn onSignedIn={signedIn} />) {
  await act(async () => { root.render(children); });
  await flush();
}

async function show(response: Reply) {
  fetchMock.mockResolvedValue(response);
  await render();
}
const enabled = async (...methods: string[]) => {
  serve({ methods });
  await render();
};
const posts = () => fetchMock.mock.calls.filter(call => (call[1] as RequestInit | undefined)?.method === "POST");
const field = (name: string) => host.querySelector<HTMLInputElement>(`input[name=${name}]`);
const button = (label: string) => [...host.querySelectorAll("button")].find(item => item.textContent === label)!;
async function setValue(input: HTMLInputElement, value: string) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
async function type(name: string, value: string) {
  await setValue(field(name)!, value);
}
/** Reveal the methods the administrator did not put first. */
async function reveal() {
  await act(async () => { button("Other ways to sign in").click(); });
  await flush();
}
async function submit() {
  await act(async () => {
    host.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  });
  await flush();
}
afterEach(() => {
  act(() => root.render(null));
  vi.clearAllMocks();
  client.signIn.email.mockReset();
  client.signIn.emailOtp.mockReset();
  client.emailOtp.sendVerificationOtp.mockReset();
  vi.useRealTimers();
});

describe("self-hosted sign-in", () => {
  it("asks the installation which methods are enabled", async () => {
    await enabled("password");
    expect(fetchMock).toHaveBeenCalledWith("/v1/selfhost/auth", expect.objectContaining({ credentials: "same-origin" }));
  });

  it("offers the administrator's first method and the rest on request", async () => {
    await enabled("email_otp", "password");
    // Only the email field and the secondary button: the password form waits.
    expect(host.querySelector("#auth-otp-email")).not.toBeNull();
    expect(field("password")).toBeNull();
    expect(host.querySelectorAll("form")).toHaveLength(1);
    expect(button("Other ways to sign in")).toBeTruthy();
    // The shell offers the language after sign-in; the card has no picker.
    expect(host.querySelector(".language-select")).toBeNull();

    await reveal();
    expect(field("password")).not.toBeNull();
    expect(host.querySelectorAll("form")).toHaveLength(2);
    expect(button("Other ways to sign in")).toBeUndefined();
  });

  it("puts the password form first when the administrator prefers it", async () => {
    await enabled("password", "email_otp");
    expect(field("password")).not.toBeNull();
    expect(host.querySelector("#auth-otp-email")).toBeNull();
    expect(host.querySelectorAll("form")).toHaveLength(1);
    expect(button("Other ways to sign in")).toBeTruthy();

    await reveal();
    expect(host.querySelector("#auth-otp-email")).not.toBeNull();
    expect(host.querySelectorAll("form")).toHaveLength(2);
  });

  it("offers no second button when the host enabled a single method", async () => {
    await enabled("password");
    expect(button("Other ways to sign in")).toBeUndefined();
    expect(field("password")).not.toBeNull();
  });

  it("shows only the password form when only password is enabled", async () => {
    await enabled("password");
    expect(host.querySelectorAll("form")).toHaveLength(1);
    expect(field("password")).not.toBeNull();
    expect(host.querySelector("#auth-otp-email")).toBeNull();
    expect(button("Send verification code")).toBeUndefined();
    client.signIn.email.mockResolvedValue({ error: null });
    await type("email", " owner@example.invalid ");
    await type("password", "a long password");
    await submit();
    expect(client.signIn.email).toHaveBeenCalledWith({ email: "owner@example.invalid", password: "a long password" });
    expect(signedIn).toHaveBeenCalledOnce();
  });

  it("shows a refused password sign-in", async () => {
    await enabled("password");
    client.signIn.email.mockResolvedValue({ error: { status: 401, message: "Invalid email or password" } });
    await type("email", "owner@example.invalid");
    await type("password", "wrong");
    await submit();
    expect(host.querySelector("[role=alert]")?.textContent).toBe("Sign-in failed: Invalid email or password");
    expect(signedIn).not.toHaveBeenCalled();
  });

  it("signs in with an emailed code and sends no bot-check token", async () => {
    await enabled("email_otp");
    expect(host.querySelectorAll("form")).toHaveLength(1);
    expect(field("password")).toBeNull();
    expect(host.querySelector(".auth-otp-turnstile")).toBeNull();
    expect(host.querySelector("h1")?.textContent).toBe("Sign in to Ato");
    client.emailOtp.sendVerificationOtp.mockResolvedValue({ error: null });
    await type("email", " Owner@Example.invalid ");
    await submit();
    expect(client.emailOtp.sendVerificationOtp).toHaveBeenCalledWith({ email: "owner@example.invalid", type: "sign-in" });
    expect(host.querySelector(".auth-otp-turnstile")).toBeNull();
    expect(host.querySelector("h1")?.textContent).toBe("Check your email");
    expect(host.textContent).toContain("We sent a 6-digit code to");
    expect(field("email")).toBeNull();

    client.signIn.emailOtp.mockResolvedValueOnce({ error: { status: 400, message: "invalid" } });
    await type("otp", "000000");
    await submit();
    expect(host.querySelector("[role=alert]")?.textContent).toBe("That code is not right. Check it and try again.");
    expect(signedIn).not.toHaveBeenCalled();

    client.signIn.emailOtp.mockResolvedValueOnce({ error: null });
    await type("otp", "123456");
    await submit();
    expect(client.signIn.emailOtp).toHaveBeenLastCalledWith({ email: "owner@example.invalid", otp: "123456" });
    expect(signedIn).toHaveBeenCalledOnce();
  });

  it("shows why a code could not be requested and stays on the address step", async () => {
    await enabled("email_otp");
    await type("email", "owner@example.invalid");
    client.emailOtp.sendVerificationOtp.mockResolvedValueOnce({ error: { status: 429 } });
    await submit();
    expect(host.querySelector("[role=alert]")?.textContent).toBe("Too many requests. Wait about a minute and try again.");
    client.emailOtp.sendVerificationOtp.mockResolvedValueOnce({ error: { status: 503 } });
    await submit();
    expect(host.querySelector("[role=alert]")?.textContent).toBe("Email sign-in is unavailable right now. Try again shortly.");
    expect(field("otp")).toBeNull();

    // The self-hosted server says no account uses that address. No code is
    // coming, so the address step stays put with the reason under the field.
    client.emailOtp.sendVerificationOtp.mockResolvedValueOnce({ data: null, error: { status: 404, error: "unknown_email" } });
    await submit();
    expect(host.querySelector("[role=alert]")?.textContent).toBe("No account uses this email address. Check the address and try again.");
    expect(field("email")?.value).toBe("owner@example.invalid");
    expect(field("otp")).toBeNull();
    expect(host.querySelector("h1")?.textContent).toBe("Sign in to Ato");
  });

  it("describes the email step as the account's address, not as an enumeration-safe send", async () => {
    await enabled("email_otp");
    expect(host.querySelector(".auth-otp-framing")?.textContent).toBe("We'll send a 6-digit code to your account's email address.");
    expect(host.textContent).not.toContain("whether or not an account exists");
  });

  it("resends a code to the same address and can return to the address step", async () => {
    vi.useFakeTimers();
    serve({ methods: ["email_otp"] });
    client.emailOtp.sendVerificationOtp.mockResolvedValue({ error: null });
    await act(async () => { root.render(<SignIn onSignedIn={signedIn} />); });
    await type("email", "owner@example.invalid");
    await act(async () => {
      host.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    await act(async () => { vi.advanceTimersByTime(31_000); });
    await act(async () => { button("Resend code").click(); });
    expect(client.emailOtp.sendVerificationOtp).toHaveBeenCalledTimes(2);
    expect(client.emailOtp.sendVerificationOtp).toHaveBeenLastCalledWith({ email: "owner@example.invalid", type: "sign-in" });
    await act(async () => { button("← Use another email").click(); });
    expect(field("email")).not.toBeNull();
    expect(field("otp")).toBeNull();
  });

  it("offers every enabled method, in the host's order, and nothing this build cannot show", async () => {
    await enabled("password", "passkey", "email_otp");
    // The administrator's first method is the only one on the screen.
    expect(field("password")).not.toBeNull();
    expect(host.querySelector("#auth-otp-email")).toBeNull();
    expect(host.querySelectorAll("form")).toHaveLength(1);

    await reveal();
    const forms = [...host.querySelectorAll("form")];
    expect(forms).toHaveLength(2);
    expect(forms[0].querySelector("input[name=password]")).not.toBeNull();
    expect(forms[1].querySelector("input[name=email]")).not.toBeNull();
    expect(forms[1].querySelector("input[name=email]")?.getAttribute("autocomplete")).toBe("username webauthn");
    expect(forms[1].querySelector("input[name=password]")).toBeNull();
    expect(host.querySelectorAll(".auth-or")).toHaveLength(2);
  });

  it("separates the offered methods and hides them while a code is out", async () => {
    await enabled("password", "email_otp");
    await reveal();
    const passwordForm = field("password")!.closest("form")!;
    const emailForm = host.querySelector("#auth-otp-email")!.closest("form")!;
    const separator = host.querySelector(".auth-or")!;
    expect(separator.getAttribute("role")).toBe("separator");
    expect(separator.textContent).toBe("or");
    expect(passwordForm.compareDocumentPosition(separator) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(separator.compareDocumentPosition(emailForm) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    client.emailOtp.sendVerificationOtp.mockResolvedValue({ error: null });
    await setValue(host.querySelector<HTMLInputElement>("#auth-otp-email")!, "owner@example.invalid");
    await act(async () => {
      emailForm.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    await flush();
    // A code is out: the other method (and its separator) leaves the screen.
    expect(field("otp")).not.toBeNull();
    expect(field("password")).toBeNull();
    expect(host.querySelectorAll(".auth-or")).toHaveLength(0);

    await act(async () => { button("← Use another email").click(); });
    await flush();
    // Back on the address step, the revealed methods are still offered.
    expect(host.querySelector("#auth-otp-email")).not.toBeNull();
    expect(field("password")).not.toBeNull();
    expect(host.querySelectorAll(".auth-or")).toHaveLength(1);
  });

  it("leaves no dangling separator when passkey is the only method", async () => {
    await enabled("passkey");
    expect(host.querySelector(".auth-or")).toBeNull();
    expect(host.querySelector("form")).toBeNull();
  });

  it("does not attempt anything automatically when the host marked nothing automatic", async () => {
    await enabled("trusted_proxy");
    expect(posts()).toHaveLength(0);
    expect(host.querySelector("[role=status]")).toBeNull();
  });

  it("shows that an automatic sign-in is in progress until it answers", async () => {
    let release: (reply: Reply) => void = () => {};
    serve({
      methods: ["trusted_proxy"],
      auto: ["trusted_proxy"],
      post: () => new Promise<Reply>(resolve => { release = resolve; }),
    });
    await render();
    expect(host.querySelector("[role=status]")?.textContent).toBe("Signing in…");
    await act(async () => { release({ ok: true, status: 200 }); });
    await flush();
    expect(signedIn).toHaveBeenCalledOnce();
  });

  it("attempts trusted_proxy once under StrictMode and signs in on 200", async () => {
    serve({ methods: ["trusted_proxy"], auto: ["trusted_proxy"], post: () => ({ ok: true, status: 200 }) });
    await render(<StrictMode><SignIn onSignedIn={signedIn} /></StrictMode>);
    const sent = posts();
    expect(sent).toHaveLength(1);
    expect(sent[0][0]).toBe("/v1/selfhost/auth/trusted-proxy");
    expect(sent[0][1]).toEqual({ method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: "{}" });
    expect(signedIn).toHaveBeenCalledOnce();
  });

  it("tries no_auth before trusted_proxy when the host offers both", async () => {
    serve({ methods: ["no_auth", "trusted_proxy"], auto: ["trusted_proxy", "no_auth"], post: () => ({ ok: true, status: 200 }) });
    await render();
    const sent = posts();
    expect(sent).toHaveLength(1);
    expect(sent[0][0]).toBe("/v1/selfhost/auth/no-auth");
    expect(signedIn).toHaveBeenCalledOnce();
  });

  it("falls back to the interactive methods when the automatic attempt is refused", async () => {
    serve({ methods: ["password", "trusted_proxy"], auto: ["trusted_proxy"], post: () => ({ ok: false, status: 401 }) });
    await render();
    expect(field("password")).not.toBeNull();
    expect(host.querySelector("[role=alert]")).toBeNull();
    expect(signedIn).not.toHaveBeenCalled();
  });

  it("offers a retry when an automatic sign-in fails and nothing else is enabled", async () => {
    let attempts = 0;
    serve({
      methods: ["trusted_proxy"],
      auto: ["trusted_proxy"],
      post: () => (++attempts === 1 ? { ok: false, status: 401 } : { ok: true, status: 200 }),
    });
    await render();
    expect(host.querySelector("[role=alert]")?.textContent).toBe("Could not complete sign-in. Try again.");
    expect(signedIn).not.toHaveBeenCalled();
    await act(async () => { button("Try again").click(); });
    await flush();
    expect(posts()).toHaveLength(2);
    expect(signedIn).toHaveBeenCalledOnce();
  });

  it("offers the network button when trusted_proxy is enabled but not automatic", async () => {
    serve({ methods: ["password", "trusted_proxy"], post: () => ({ ok: false, status: 401 }) });
    await render();
    expect(posts()).toHaveLength(0);
    await reveal();
    const network = button("Continue with network sign-in");
    expect(network).toBeTruthy();
    await act(async () => { network.click(); });
    await flush();
    expect(posts()).toHaveLength(1);
    expect(posts()[0][0]).toBe("/v1/selfhost/auth/trusted-proxy");
    expect(host.querySelector("[role=alert]")?.textContent).toBe("Network sign-in is not available for this device.");
  });

  it("explains how a pairing link is used", async () => {
    await enabled("local_pairing");
    expect(host.querySelector(".auth-otp-framing")?.textContent).toBe("To sign in with a pairing link, run pair on the host and open the link it prints.");
    expect(host.querySelector("form")).toBeNull();
  });

  it("offers no form when the methods cannot be read", async () => {
    for (const response of [{ ok: false }, { ok: true, status: 200, json: async () => ({ smtp: {} }) }]) {
      await show(response);
      expect(host.querySelector("form")).toBeNull();
      expect(host.querySelector("[role=alert]")?.textContent).toBe("Could not load your data.");
      act(() => root.render(null));
    }
  });
});
