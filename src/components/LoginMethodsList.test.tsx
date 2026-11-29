// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { act } from "react";
import LoginMethodsList from "./LoginMethodsList";
import type { AccountAuthState } from "../auth/accountTypes";
import type { LoginMethod } from "../api/loginMethodsClient";
import type { PasskeyResult } from "../auth/passkey";

vi.mock("../auth/passkeySupport", () => ({ supportsPasskeys: () => true }));

const SIGNED_IN: AccountAuthState = {
  status: "signed_in",
  session: { user: { id: "u1", email: "demo@ato.run" } },
};

let container: HTMLDivElement;
let root: Root | null = null;

beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
});

afterEach(() => {
  act(() => {
    root?.unmount();
  });
  container.remove();
  vi.restoreAllMocks();
});

async function mount(
  loadMethods: () => Promise<LoginMethod[]>,
  addPasskeyImpl?: () => Promise<PasskeyResult<void>>,
  accountState: AccountAuthState = SIGNED_IN,
) {
  await act(async () => {
    root = createRoot(container);
    root.render(
      createElement(LoginMethodsList, {
        accountState,
        loadMethods,
        addPasskeyImpl,
      }),
    );
  });
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

function text() {
  return container.textContent ?? "";
}

describe("LoginMethodsList", () => {
  it("renders nothing when signed out", async () => {
    await mount(async () => [], undefined, { status: "signed_out" });
    expect(container.innerHTML).toBe("");
  });

  it("lists email OTP and passkeys, and never presents a social account as a sign-in method", async () => {
    await mount(async () => [
      { kind: "social_account", id: "a1", providerId: "github", createdAt: "2026-07-01T00:00:00.000Z" },
      { kind: "verified_email_otp", id: "a2", email: "demo@ato.run", createdAt: "2026-06-01T00:00:00.000Z" },
      { kind: "passkey", id: "a3", name: "MacBook Touch ID", createdAt: "2026-05-01T00:00:00.000Z" },
    ]);

    // A leftover social `account` row is not a way to sign in to Ato any
    // more — GitHub belongs under Connections, not under sign-in methods.
    expect(text()).not.toContain("GitHub");
    expect(text()).toContain("Passkeys");
    expect(text()).toContain("Recovery email");
    expect(text()).toContain("demo@ato.run · Verified");
    expect(text()).toContain("Passkey — MacBook Touch ID");
    // Removing a method needs a step-up flow ato-pwa doesn't have yet — no
    // button that would only ever fail should be offered.
    expect(
      Array.from(container.querySelectorAll("button")).some((b) => b.textContent === "Remove"),
    ).toBe(false);
  });

  it("renders a retry-capable error state when loading fails", async () => {
    await mount(async () => {
      throw new Error("network down");
    });
    expect(text()).toContain("Sign-in methods unavailable");
    const retry = Array.from(container.querySelectorAll("button")).find(
      (b) => b.textContent === "Retry",
    ) as HTMLButtonElement;
    expect(retry).toBeTruthy();
  });

  it("Add a passkey calls the real addPasskey and refreshes the list on success", async () => {
    let loadCount = 0;
    const loadMethods = async () => {
      loadCount += 1;
      return [];
    };
    const addPasskeyImpl = vi.fn().mockResolvedValue({ ok: true, value: undefined });
    await mount(loadMethods, addPasskeyImpl);
    expect(loadCount).toBe(1);

    const addBtn = Array.from(container.querySelectorAll("button")).find(
      (b) => b.textContent === "Add passkey",
    ) as HTMLButtonElement;
    await act(async () => {
      addBtn.click();
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(addPasskeyImpl).toHaveBeenCalledOnce();
    expect(loadCount).toBe(2);
  });

  it("shows the error message when adding a passkey fails (not cancelled)", async () => {
    const addPasskeyImpl = vi.fn().mockResolvedValue({
      ok: false,
      cancelled: false,
      message: "Could not add passkey.",
    });
    await mount(async () => [], addPasskeyImpl);

    const addBtn = Array.from(container.querySelectorAll("button")).find(
      (b) => b.textContent === "Add passkey",
    ) as HTMLButtonElement;
    await act(async () => {
      addBtn.click();
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(text()).toContain("Could not add passkey.");
  });

  it("quietly ignores a cancelled passkey ceremony — no error shown", async () => {
    const addPasskeyImpl = vi.fn().mockResolvedValue({
      ok: false,
      cancelled: true,
      message: "cancelled",
    });
    await mount(async () => [], addPasskeyImpl);

    const addBtn = Array.from(container.querySelectorAll("button")).find(
      (b) => b.textContent === "Add passkey",
    ) as HTMLButtonElement;
    await act(async () => {
      addBtn.click();
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(text()).not.toContain("cancelled");
  });
});
