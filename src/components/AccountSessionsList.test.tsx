// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { act } from "react";
import AccountSessionsList from "./AccountSessionsList";
import type { AccountAuthState } from "../auth/accountTypes";
import type { AccountSessionEntry } from "../api/accountSessionsClient";

const SIGNED_IN: AccountAuthState = {
  status: "signed_in",
  session: { user: { id: "u1", email: "demo@ato.run" } },
};

const CURRENT: AccountSessionEntry = {
  kind: "browser",
  id: "sess_1",
  deviceName: "Chrome on macOS",
  ipAddress: "203.0.113.4",
  createdAt: "2026-07-01T00:00:00.000Z",
  updatedAt: "2026-07-14T00:00:00.000Z",
  expiresAt: "2026-08-01T00:00:00.000Z",
  revokedAt: null,
  isCurrent: true,
};

const OTHER: AccountSessionEntry = {
  kind: "desktop",
  id: "dev_1",
  deviceName: "ato-desktop/0.9.0",
  ipAddress: null,
  createdAt: "2026-06-01T00:00:00.000Z",
  updatedAt: "2026-06-20T00:00:00.000Z",
  expiresAt: "2026-09-01T00:00:00.000Z",
  revokedAt: null,
  isCurrent: false,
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
  loadSessions: () => Promise<AccountSessionEntry[]>,
  revoke?: (kind: AccountSessionEntry["kind"], id: string) => Promise<boolean>,
  accountState: AccountAuthState = SIGNED_IN,
) {
  await act(async () => {
    root = createRoot(container);
    root.render(
      createElement(AccountSessionsList, {
        accountState,
        loadSessions,
        revoke,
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

describe("AccountSessionsList", () => {
  it("renders nothing when signed out", async () => {
    await mount(
      async () => [CURRENT],
      undefined,
      { status: "signed_out" },
    );
    expect(container.innerHTML).toBe("");
  });

  it("loads and renders sessions, marking the current one distinctly with no revoke button", async () => {
    await mount(async () => [CURRENT, OTHER]);

    expect(text()).toContain("This device");
    expect(text()).toContain("Ato Desktop");
    expect(text()).toContain("203.0.113.4");

    // The current-session row has no "Sign out" button at all. Exclude the
    // trailing "Sign out from all other devices" bulk-action row — this
    // assertion is about the two PER-SESSION rows specifically.
    const rows = Array.from(container.querySelectorAll(".settings-action-row")).filter(
      (r) => !r.textContent?.includes("Sign out from all other devices"),
    );
    expect(rows).toHaveLength(2);
    const currentRow = rows.find((r) => r.textContent?.includes("This device"));
    expect(currentRow?.querySelector("button")).toBeNull();
    const otherRow = rows.find((r) => !r.textContent?.includes("This device"));
    expect(otherRow?.querySelector("button")?.textContent).toBe("Sign out");
  });

  it("never labels a timestamp 'last seen' — uses an approximate caption instead", async () => {
    await mount(async () => [CURRENT]);
    expect(text().toLowerCase()).not.toContain("last seen");
    expect(text()).toContain("Last active around");
  });

  it("renders a retry-capable error state when loading fails, without crashing", async () => {
    await mount(async () => {
      throw new Error("network down");
    });
    expect(text()).toContain("Sessions unavailable");
    const retry = container.querySelector("button");
    expect(retry?.textContent).toBe("Retry");
  });

  it("retry re-fetches and recovers from the error state", async () => {
    let calls = 0;
    await mount(async () => {
      calls += 1;
      if (calls === 1) throw new Error("network down");
      return [CURRENT];
    });
    expect(text()).toContain("Sessions unavailable");

    await act(async () => {
      (container.querySelector("button") as HTMLButtonElement).click();
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(text()).toContain("This device");
    expect(calls).toBe(2);
  });

  it("renders an empty state with no sessions", async () => {
    await mount(async () => []);
    expect(text()).toContain("No active sessions.");
  });

  it("requires a two-step confirm before revoking a non-current session", async () => {
    const revoke = vi.fn().mockResolvedValue(true);
    await mount(async () => [CURRENT, OTHER], revoke);

    const signOutBtn = Array.from(container.querySelectorAll("button")).find(
      (b) => b.textContent === "Sign out",
    ) as HTMLButtonElement;

    await act(async () => {
      signOutBtn.click();
    });
    // Not revoked yet — only entered the confirming state.
    expect(revoke).not.toHaveBeenCalled();
    expect(text()).toContain("Confirm sign out");

    const confirmBtn = Array.from(container.querySelectorAll("button")).find(
      (b) => b.textContent === "Confirm sign out",
    ) as HTMLButtonElement;
    await act(async () => {
      confirmBtn.click();
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(revoke).toHaveBeenCalledWith("desktop", "dev_1");
    // The row disappears from the list after a successful revoke.
    expect(text()).not.toContain("Ato Desktop");
  });

  it("cancel backs out of the confirm step without revoking", async () => {
    const revoke = vi.fn().mockResolvedValue(true);
    await mount(async () => [CURRENT, OTHER], revoke);

    const signOutBtn = Array.from(container.querySelectorAll("button")).find(
      (b) => b.textContent === "Sign out",
    ) as HTMLButtonElement;
    await act(async () => {
      signOutBtn.click();
    });

    const cancelBtn = Array.from(container.querySelectorAll("button")).find(
      (b) => b.textContent === "Cancel",
    ) as HTMLButtonElement;
    await act(async () => {
      cancelBtn.click();
    });

    expect(revoke).not.toHaveBeenCalled();
    expect(text()).toContain("Ato Desktop");
    expect(text()).toContain("Sign out");
  });

  it("shows an error and keeps the row when revoke fails", async () => {
    const revoke = vi.fn().mockRejectedValue(new Error("boom"));
    await mount(async () => [CURRENT, OTHER], revoke);

    const signOutBtn = Array.from(container.querySelectorAll("button")).find(
      (b) => b.textContent === "Sign out",
    ) as HTMLButtonElement;
    await act(async () => {
      signOutBtn.click();
    });
    const confirmBtn = Array.from(container.querySelectorAll("button")).find(
      (b) => b.textContent === "Confirm sign out",
    ) as HTMLButtonElement;
    await act(async () => {
      confirmBtn.click();
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(text()).toContain("Could not sign out that session");
    expect(text()).toContain("Ato Desktop");
  });

  it("Sign out all revokes every OTHER session but never the current one", async () => {
    const revoke = vi.fn().mockResolvedValue(true);
    const OTHER_2: AccountSessionEntry = { ...OTHER, id: "dev_2", deviceName: "ato-cli/0.9.0" };
    await mount(async () => [CURRENT, OTHER, OTHER_2], revoke);

    const signOutAllBtn = Array.from(container.querySelectorAll("button")).find(
      (b) => b.textContent === "Sign out all",
    ) as HTMLButtonElement;
    await act(async () => {
      signOutAllBtn.click();
    });
    expect(revoke).not.toHaveBeenCalled();

    const confirmBtn = Array.from(container.querySelectorAll("button")).find(
      (b) => b.textContent === "Confirm sign out all",
    ) as HTMLButtonElement;
    await act(async () => {
      confirmBtn.click();
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(revoke).toHaveBeenCalledTimes(2);
    expect(revoke).toHaveBeenCalledWith("desktop", "dev_1");
    expect(revoke).toHaveBeenCalledWith("desktop", "dev_2");
    expect(revoke).not.toHaveBeenCalledWith("browser", "sess_1");
    expect(text()).toContain("This device");
    expect(text()).not.toContain("dev_1");
  });

  it("does not offer Sign out all when the current session is the only one", async () => {
    await mount(async () => [CURRENT]);
    expect(
      Array.from(container.querySelectorAll("button")).some((b) => b.textContent === "Sign out all"),
    ).toBe(false);
  });
});
