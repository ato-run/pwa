// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("./accountSession", () => ({ fetchAccountSession: vi.fn() }));

import {
  cancelAuthRecovery,
  completeAuthRecovery,
  dismissAuthRecovery,
  endAuthRecoveryForSignOut,
  fetchWithAuthRecovery,
  getAuthRecoveryView,
  noteAuthRecoveryAccountState,
  registerAuthRecoveryAccount,
  requestAuthRecovery,
  resetAuthRecoveryForTests,
  type AuthRecoveryDeps,
} from "./authRecovery";
import { invalidateAccountAuthWork } from "./accountAuthEpoch";
import type { AccountAuthState, AccountSession } from "./accountTypes";

const session: AccountSession = { user: { id: "user_1" } };
const signedIn: AccountAuthState = { status: "signed_in", session };

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

class FakeChannel {
  static instances: FakeChannel[] = [];
  onmessage: ((event: MessageEvent) => void) | null = null;
  posted: unknown[] = [];
  closed = false;
  constructor() {
    FakeChannel.instances.push(this);
  }
  postMessage(data: unknown) {
    this.posted.push(data);
  }
  close() {
    this.closed = true;
  }
}

let commit: ReturnType<typeof vi.fn>;

function setup(overrides: Partial<AuthRecoveryDeps> = {}) {
  FakeChannel.instances = [];
  const deps: AuthRecoveryDeps = {
    fetchServerState: vi.fn(async () => "expired" as const),
    fetchSession: vi.fn(async () => null),
    createChannel: () => new FakeChannel() as unknown as BroadcastChannel,
    ...overrides,
  };
  resetAuthRecoveryForTests(deps);
  commit = vi.fn();
  registerAuthRecoveryAccount(commit);
  noteAuthRecoveryAccountState(signedIn);
  return deps;
}

async function flush() {
  for (let i = 0; i < 5; i += 1) await Promise.resolve();
}

beforeEach(() => {
  vi.useRealTimers();
});

afterEach(() => {
  resetAuthRecoveryForTests();
  vi.useRealTimers();
});

describe("auth recovery single flight", () => {
  it("joins ten concurrent requests into one challenge and resolves them together", async () => {
    const deps = setup();
    const outcomes = Promise.all(
      Array.from({ length: 10 }, (_, i) => requestAuthRecovery(i % 2 ? "api" : "frame")),
    );
    await flush();
    expect(deps.fetchServerState).toHaveBeenCalledTimes(1);
    expect(getAuthRecoveryView()).toEqual({ kind: "challenge", attempt: 1 });

    completeAuthRecovery(signedIn);
    expect(await outcomes).toEqual(Array(10).fill("recovered"));
    expect(commit).toHaveBeenCalledTimes(1);
    expect(commit).toHaveBeenCalledWith(signedIn);
    // Other same-origin documents are told to re-check.
    expect(FakeChannel.instances.some((c) => c.posted.length === 1)).toBe(true);
    // The sign-in UI may finish (passkey enrollment) before it closes.
    expect(getAuthRecoveryView().kind).toBe("finishing");
    dismissAuthRecovery();
    expect(getAuthRecoveryView()).toEqual({ kind: "idle" });
  });

  it("replays a 401 read exactly once after recovery, and never a mutation", async () => {
    setup();
    const read = vi
      .fn<() => Promise<Response>>()
      .mockResolvedValueOnce(new Response(null, { status: 401 }))
      .mockResolvedValueOnce(new Response("{}", { status: 200 }));
    const pending = fetchWithAuthRecovery(read, "GET");
    await flush();
    completeAuthRecovery(signedIn);
    expect((await pending).status).toBe(200);
    expect(read).toHaveBeenCalledTimes(2);
    dismissAuthRecovery();

    const write = vi.fn(async () => new Response(null, { status: 401 }));
    expect((await fetchWithAuthRecovery(write, "POST")).status).toBe(401);
    expect(write).toHaveBeenCalledTimes(1);
    // The mutation still surfaces the challenge.
    await flush();
    expect(getAuthRecoveryView().kind).toBe("challenge");
  });

  it("does not challenge a visitor the shell never saw signed in", async () => {
    const deps = setup();
    noteAuthRecoveryAccountState({ status: "signed_out" });
    expect(await requestAuthRecovery("api")).toBe("unavailable");
    expect(deps.fetchServerState).not.toHaveBeenCalled();
  });

  it.each(["signed_out", "revoked"] as const)(
    "offers no challenge and no replay when the session was %s",
    async (state) => {
      setup({ fetchServerState: vi.fn(async () => state) });
      const read = vi.fn(async () => new Response(null, { status: 401 }));
      expect((await fetchWithAuthRecovery(read, "GET")).status).toBe(401);
      expect(read).toHaveBeenCalledTimes(1);
      expect(getAuthRecoveryView()).toEqual({ kind: "idle" });
      expect(commit).not.toHaveBeenCalled();
    },
  );

  it("adopts a session another document already recovered, without a challenge", async () => {
    setup({
      fetchServerState: vi.fn(async () => "signed_in" as const),
      fetchSession: vi.fn(async () => session),
    });
    expect(await requestAuthRecovery("frame")).toBe("recovered");
    expect(commit).toHaveBeenCalledWith(signedIn);
    expect(getAuthRecoveryView()).toEqual({ kind: "idle" });
  });

  it("does not sign back in when a sign-out races a late get-session response", async () => {
    const server = deferred<"signed_in">();
    const read = deferred<AccountSession | null>();
    setup({
      fetchServerState: vi.fn(() => server.promise),
      fetchSession: vi.fn(() => read.promise),
    });
    const outcome = requestAuthRecovery("frame");
    server.resolve("signed_in");
    await flush();
    // Sign-out advances the auth epoch while the session read is in flight;
    // the epoch fence alone must refuse the late session.
    invalidateAccountAuthWork();
    read.resolve(session);
    expect(await outcome).toBe("signed_out");
    await flush();
    expect(commit).not.toHaveBeenCalled();
  });

  it("closes an open challenge on explicit sign-out", async () => {
    setup();
    const outcome = requestAuthRecovery("frame");
    await flush();
    expect(getAuthRecoveryView().kind).toBe("challenge");
    endAuthRecoveryForSignOut();
    expect(await outcome).toBe("signed_out");
    expect(getAuthRecoveryView()).toEqual({ kind: "idle" });
    // After sign-out a 401 read no longer starts a challenge at all.
    const read = vi.fn(async () => new Response(null, { status: 401 }));
    expect((await fetchWithAuthRecovery(read, "GET")).status).toBe(401);
    expect(read).toHaveBeenCalledTimes(1);
    expect(getAuthRecoveryView()).toEqual({ kind: "idle" });
  });

  it("does not commit a stale session a watcher read after sign-out", async () => {
    const read = deferred<AccountSession | null>();
    setup({ fetchSession: vi.fn(() => read.promise) });
    const outcome = requestAuthRecovery("frame");
    await flush();
    expect(getAuthRecoveryView().kind).toBe("challenge");
    const channel = FakeChannel.instances.at(-1)!;
    channel.onmessage?.({ data: { type: "signed-in" } } as MessageEvent);
    invalidateAccountAuthWork();
    read.resolve(session);
    expect(await outcome).toBe("signed_out");
    expect(commit).not.toHaveBeenCalled();

    // The in-shell sign-in is fenced the same way.
    setup();
    const second = requestAuthRecovery("frame");
    await flush();
    invalidateAccountAuthWork();
    completeAuthRecovery(signedIn);
    expect(await second).toBe("signed_out");
    expect(commit).not.toHaveBeenCalled();
  });

  it("resumes on a BroadcastChannel hint from the sign-in popup", async () => {
    const fetchSession = vi.fn(async () => session as AccountSession | null);
    setup({ fetchSession });
    const outcome = requestAuthRecovery("frame");
    await flush();
    FakeChannel.instances.at(-1)!.onmessage?.({ data: { type: "signed-in" } } as MessageEvent);
    expect(await outcome).toBe("recovered");
    expect(commit).toHaveBeenCalledWith(signedIn);
    expect(getAuthRecoveryView()).toEqual({ kind: "idle" });
    expect(FakeChannel.instances.at(-1)!.closed).toBe(true);
  });

  it("falls back to polling when BroadcastChannel is unavailable", async () => {
    vi.useFakeTimers();
    let signedInElsewhere = false;
    setup({
      createChannel: () => null,
      fetchSession: vi.fn(async () => (signedInElsewhere ? session : null)),
    });
    const outcome = requestAuthRecovery("frame");
    await vi.advanceTimersByTimeAsync(0);
    expect(getAuthRecoveryView().kind).toBe("challenge");
    await vi.advanceTimersByTimeAsync(1600);
    expect(commit).not.toHaveBeenCalled();
    signedInElsewhere = true;
    await vi.advanceTimersByTimeAsync(1600);
    expect(await outcome).toBe("recovered");
    expect(commit).toHaveBeenCalledTimes(1);
  });

  it("lets the person cancel, and starts a fresh challenge next time", async () => {
    setup();
    const first = requestAuthRecovery("frame");
    await flush();
    cancelAuthRecovery();
    expect(await first).toBe("cancelled");
    expect(getAuthRecoveryView()).toEqual({ kind: "idle" });
    void requestAuthRecovery("frame");
    await flush();
    expect(getAuthRecoveryView()).toEqual({ kind: "challenge", attempt: 2 });
  });
});
