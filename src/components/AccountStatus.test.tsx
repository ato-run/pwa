// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { act } from "react";
import AccountStatus from "./AccountStatus";
import type { AccountAuthState } from "../auth/accountTypes";

// AccountStatus.tsx is statically imported (module-load-time side effects,
// including accountAuthClient.ts's createAuthClient() call), so stubbing
// global fetch inside a test body would be too late to affect it — mock at
// the function boundary instead.
vi.mock("../auth/passkey", () => ({
  signInWithPasskey: vi.fn(),
}));

import { signInWithPasskey } from "../auth/passkey";
import type { SignInInitiationResult } from "../auth/accountCallback";
const mockSignInPasskey = signInWithPasskey as ReturnType<typeof vi.fn>;

let container: HTMLDivElement;
let root: Root | null = null;

beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  mockSignInPasskey.mockReset();
});

afterEach(() => {
  act(() => {
    root?.unmount();
  });
  container.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

async function mount(props: {
  accountState: AccountAuthState;
  onSignIn?: () => Promise<SignInInitiationResult>;
  onSignOut?: () => void;
  onAccountSignedIn?: (s: AccountAuthState) => void;
}) {
  await act(async () => {
    root = createRoot(container);
    root.render(
      createElement(AccountStatus, {
        accountState: props.accountState,
        onSignIn: props.onSignIn ?? (async () => ({ ok: true, message: null })),
        onSignOut: props.onSignOut ?? (() => {}),
        onAccountSignedIn: props.onAccountSignedIn ?? (() => {}),
      }),
    );
  });
}

function findButton(text: string): HTMLButtonElement | undefined {
  return Array.from(container.querySelectorAll("button")).find((b) =>
    b.textContent?.includes(text),
  );
}

/** Flush pending microtask AND macrotask queues — needed because
 *  onSignIn's/passkey's promise chains can run through several async hops,
 *  more than a couple of bare `Promise.resolve()` ticks reliably drains. */
async function flush() {
  for (let i = 0; i < 5; i += 1) {
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
}

describe("AccountStatus — signed_out", () => {
  it("renders the first-party sign-in and passkey as peer options", async () => {
    await mount({ accountState: { status: "signed_out" } });
    expect(findButton("Sign in")).toBeTruthy();
    expect(findButton("Use a passkey")).toBeTruthy();
  });

  it("describes only the account, not local runtime control the web cannot offer (#745)", async () => {
    await mount({ accountState: { status: "signed_out" } });
    expect(container.textContent).toContain("Sign in to manage your apps and account.");
    expect(container.textContent).not.toContain("Local runtime control");
    expect(container.textContent).not.toContain("Local only");
  });

  it("calls onSignIn when the Sign in button is clicked", async () => {
    const onSignIn = vi.fn().mockResolvedValue({ ok: true, message: null });
    await mount({ accountState: { status: "signed_out" }, onSignIn });

    await act(async () => {
      findButton("Sign in")!.click();
      await flush();
    });

    expect(onSignIn).toHaveBeenCalledOnce();
  });

  // Regression test for the ato-pwa#265 review finding: initiateSignIn used
  // to be a synchronous, always-navigating window.location.href assignment —
  // any failure could only ever surface on the provider's own page. It is now
  // async and can resolve `{ ok: false, message }` WITHOUT navigating, and
  // the button must surface that instead of silently doing nothing.
  it("Sign in button awaits onSignIn and shows an error message on failure", async () => {
    const onSignIn = vi.fn().mockResolvedValue({ ok: false, message: "github disabled" });
    await mount({ accountState: { status: "signed_out" }, onSignIn });

    await act(async () => {
      findButton("Sign in")!.click();
      await flush();
    });

    expect(onSignIn).toHaveBeenCalledOnce();
    expect(container.textContent).toContain("github disabled");
  });

  it("passkey button calls onAccountSignedIn with a signed_in state on success", async () => {
    mockSignInPasskey.mockResolvedValue({
      ok: true,
      value: { user: { id: "u1", email: "a@b.com" }, expiresAt: null },
    });
    const onAccountSignedIn = vi.fn();
    await mount({ accountState: { status: "signed_out" }, onAccountSignedIn });

    await act(async () => {
      findButton("Use a passkey")!.click();
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(onAccountSignedIn).toHaveBeenCalledWith({
      status: "signed_in",
      session: { user: { id: "u1", email: "a@b.com" }, expiresAt: null },
    });
  });

  it("passkey cancel shows no alarming error and does not sign in", async () => {
    mockSignInPasskey.mockResolvedValue({ ok: false, cancelled: true, message: "auth cancelled" });
    const onAccountSignedIn = vi.fn();
    await mount({ accountState: { status: "signed_out" }, onAccountSignedIn });

    await act(async () => {
      findButton("Use a passkey")!.click();
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(onAccountSignedIn).not.toHaveBeenCalled();
    expect(container.textContent).not.toContain("cancelled");
  });
});

describe("AccountStatus — other states (regression)", () => {
  it("error state still shows only a single Retry sign in button", async () => {
    await mount({ accountState: { status: "error", message: "boom" } });
    expect(findButton("Retry sign in")).toBeTruthy();
    expect(findButton("Use a passkey")).toBeFalsy();
  });

  it("error state's Retry sign in button awaits onSignIn and surfaces a failure", async () => {
    const onSignIn = vi.fn().mockResolvedValue({ ok: false, message: "still unreachable" });
    await mount({ accountState: { status: "error", message: "boom" }, onSignIn });

    await act(async () => {
      findButton("Retry sign in")!.click();
      await flush();
    });

    expect(onSignIn).toHaveBeenCalledOnce();
    expect(container.textContent).toContain("still unreachable");
  });

  it("signed_in state still shows Sign out and calls onSignOut", async () => {
    const onSignOut = vi.fn();
    await mount({
      accountState: {
        status: "signed_in",
        session: { user: { id: "u1", email: "a@b.com", name: "A B" } },
      },
      onSignOut,
    });
    findButton("Sign out")!.click();
    expect(onSignOut).toHaveBeenCalledOnce();
  });

  it("signed_in state shows the real profile photo when the account has one — same as the header avatar", async () => {
    await mount({
      accountState: {
        status: "signed_in",
        session: {
          user: { id: "u1", email: "a@b.com", name: "A B", image: "https://example.com/pic.png" },
        },
      },
    });
    const img = container.querySelector(".settings-hero-avatar img") as HTMLImageElement;
    expect(img).toBeTruthy();
    expect(img.src).toBe("https://example.com/pic.png");
    expect(container.querySelector(".settings-hero-avatar")?.textContent).toBe("");
  });

  it("signed_in state falls back to the name's initial when there is no profile photo", async () => {
    await mount({
      accountState: {
        status: "signed_in",
        session: { user: { id: "u1", email: "a@b.com", name: "A B" } },
      },
    });
    expect(container.querySelector(".settings-hero-avatar img")).toBeNull();
    expect(container.querySelector(".settings-hero-avatar")?.textContent).toBe("A");
  });

  it("loading state renders no buttons", async () => {
    await mount({ accountState: { status: "loading" } });
    expect(container.querySelector("button")).toBeNull();
  });
});
