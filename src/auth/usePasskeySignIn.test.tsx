// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { act } from "react";

vi.mock("./passkey", () => ({
  signInWithPasskey: vi.fn(),
}));

import { signInWithPasskey } from "./passkey";
import { usePasskeySignIn } from "./usePasskeySignIn";
import type { AccountAuthState } from "./accountTypes";

const mockSignIn = signInWithPasskey as ReturnType<typeof vi.fn>;

let container: HTMLDivElement;
let root: Root | null = null;

beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  mockSignIn.mockReset();
});

afterEach(() => {
  act(() => {
    root?.unmount();
  });
  container.remove();
  vi.restoreAllMocks();
});

function Harness({ onSignedIn }: { onSignedIn: (s: AccountAuthState) => void }) {
  const { busy, error, trigger } = usePasskeySignIn(onSignedIn);
  return createElement(
    "div",
    null,
    createElement("span", { "data-testid": "busy" }, busy ? "busy" : "idle"),
    createElement("span", { "data-testid": "error" }, error ?? ""),
    createElement(
      "button",
      { onClick: () => void trigger() },
      "trigger",
    ),
  );
}

async function mount(onSignedIn: (s: AccountAuthState) => void) {
  await act(async () => {
    root = createRoot(container);
    root.render(createElement(Harness, { onSignedIn }));
  });
}

function click() {
  const btn = container.querySelector("button") as HTMLButtonElement;
  btn.click();
}

describe("usePasskeySignIn", () => {
  it("calls onSignedIn with a signed_in state on success", async () => {
    mockSignIn.mockResolvedValue({
      ok: true,
      value: { user: { id: "u1", email: "a@b.com" }, expiresAt: null },
    });
    const onSignedIn = vi.fn();
    await mount(onSignedIn);

    await act(async () => {
      click();
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(onSignedIn).toHaveBeenCalledWith({
      status: "signed_in",
      session: { user: { id: "u1", email: "a@b.com" }, expiresAt: null },
    });
    expect(container.querySelector('[data-testid="busy"]')?.textContent).toBe("idle");
    expect(container.querySelector('[data-testid="error"]')?.textContent).toBe("");
  });

  it("shows no error and does not call onSignedIn when the user cancels", async () => {
    mockSignIn.mockResolvedValue({ ok: false, cancelled: true, message: "auth cancelled" });
    const onSignedIn = vi.fn();
    await mount(onSignedIn);

    await act(async () => {
      click();
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(onSignedIn).not.toHaveBeenCalled();
    expect(container.querySelector('[data-testid="error"]')?.textContent).toBe("");
  });

  it("surfaces the message and does not call onSignedIn on a real failure", async () => {
    mockSignIn.mockResolvedValue({ ok: false, cancelled: false, message: "network error" });
    const onSignedIn = vi.fn();
    await mount(onSignedIn);

    await act(async () => {
      click();
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(onSignedIn).not.toHaveBeenCalled();
    expect(container.querySelector('[data-testid="error"]')?.textContent).toBe("network error");
  });
});

describe("passkey concurrency", () => {
  it("does not publish a late result after logout", async () => {
    const { invalidateAccountAuthWork } = await import("./accountAuthEpoch");
    let resolve!: (value: unknown) => void;
    mockSignIn.mockReturnValue(new Promise(r => { resolve = r; }));
    const onSignedIn = vi.fn();
    await mount(onSignedIn);
    await act(async () => { click(); click(); });
    expect(mockSignIn).toHaveBeenCalledOnce();
    invalidateAccountAuthWork();
    await act(async () => { resolve({ ok: true, value: { user: { id: "late" } } }); });
    expect(onSignedIn).not.toHaveBeenCalled();
    expect(container.querySelector('[data-testid="busy"]')?.textContent).toBe("idle");
  });
  it("recovers from a rejected promise without getting stuck", async () => {
    mockSignIn.mockRejectedValue(new Error("offline"));
    const onSignedIn = vi.fn();
    await mount(onSignedIn);
    await act(async () => { click(); });
    expect(onSignedIn).not.toHaveBeenCalled();
    expect(container.querySelector('[data-testid="busy"]')?.textContent).toBe("idle");
    expect(container.querySelector('[data-testid="error"]')?.textContent).toContain("use email");
  });
});
