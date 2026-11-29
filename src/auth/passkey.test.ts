// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// Unit coverage for result handling. passkeySession.test.ts also runs the
// installed SDK against the actual session-only authentication wire shape.
vi.mock("./accountAuthClient", () => ({
  accountAuthClient: {
    signIn: { passkey: vi.fn() },
    passkey: { addPasskey: vi.fn() },
  },
}));

import { accountAuthClient } from "./accountAuthClient";
import { signInWithPasskey, addPasskey } from "./passkey";

const mockSignInPasskey = accountAuthClient.signIn.passkey as ReturnType<typeof vi.fn>;
const mockAddPasskey = accountAuthClient.passkey.addPasskey as ReturnType<typeof vi.fn>;
/** The session read is a plain GET of /api/auth/get-session; answer it like better-auth would. */
const mockGetSession = vi.fn();

beforeEach(() => {
  mockSignInPasskey.mockReset();
  mockAddPasskey.mockReset();
  mockGetSession.mockReset();
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
    if (!String(input).includes("/api/auth/get-session")) throw new Error(`unexpected fetch ${String(input)}`);
    const { data, error } = (await mockGetSession()) ?? { data: null, error: null };
    return error
      ? new Response(null, { status: error.status })
      : new Response(JSON.stringify(data), { status: 200, headers: { "content-type": "application/json" } });
  }));
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("signInWithPasskey", () => {
  it("returns the normalized session on success", async () => {
    mockSignInPasskey.mockResolvedValue({
      data: { session: { userId: "usr_1" } },
      error: null,
    });
    mockGetSession.mockResolvedValue({
      data: {
        user: { id: "usr_1", email: "a@b.com", name: "A B", image: null },
        session: { expiresAt: new Date("2026-06-01T00:00:00.000Z") },
      },
      error: null,
    });

    const result = await signInWithPasskey();
    expect(result.ok).toBe(true);
    expect(mockGetSession).toHaveBeenCalledOnce();
    if (result.ok) {
      expect(result.value.user.id).toBe("usr_1");
      expect(result.value.expiresAt).toBe("2026-06-01T00:00:00.000Z");
    }
  });

  it("treats AUTH_CANCELLED as a cancelled (not alarming) outcome", async () => {
    mockSignInPasskey.mockResolvedValue({
      data: null,
      error: { code: "AUTH_CANCELLED", message: "auth cancelled", status: 400, statusText: "BAD_REQUEST" },
    });

    const result = await signInWithPasskey();
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.cancelled).toBe(true);
    }
    expect(mockGetSession).not.toHaveBeenCalled();
  });

  it("surfaces a non-cancel error message", async () => {
    mockSignInPasskey.mockResolvedValue({
      data: null,
      error: { message: "no passkey registered", status: 404, statusText: "NOT_FOUND" },
    });

    const result = await signInWithPasskey();
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.cancelled).toBe(false);
      expect(result.message).toBe("no passkey registered");
    }
    expect(mockGetSession).not.toHaveBeenCalled();
  });

  it("fails gracefully when the server returns no user", async () => {
    mockSignInPasskey.mockResolvedValue({ data: { session: { userId: "usr_1" } }, error: null });
    mockGetSession.mockResolvedValue({ data: null, error: null });

    const result = await signInWithPasskey();
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.message).toContain("did not return a session");
    }
  });
});

describe("addPasskey", () => {
  it("returns success for the 1.7.4 registration response", async () => {
    mockAddPasskey.mockResolvedValue({ data: { id: "pk-1" }, error: null });

    const result = await addPasskey("My laptop");
    expect(result.ok).toBe(true);
    expect(mockAddPasskey).toHaveBeenCalledWith({ name: "My laptop" });
  });

  it("calls addPasskey with no args when no name is given", async () => {
    mockAddPasskey.mockResolvedValue({ data: { id: "pk-1" }, error: null });

    await addPasskey();
    expect(mockAddPasskey).toHaveBeenCalledWith(undefined);
  });

  it("treats ERROR_CEREMONY_ABORTED as a cancelled outcome", async () => {
    mockAddPasskey.mockResolvedValue({
      data: null,
      error: { code: "ERROR_CEREMONY_ABORTED", message: "registration cancelled", status: 400, statusText: "BAD_REQUEST" },
    });

    const result = await addPasskey();
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.cancelled).toBe(true);
    }
  });

  it("surfaces a non-cancel registration error", async () => {
    mockAddPasskey.mockResolvedValue({
      data: null,
      error: { message: "authenticator not supported", status: 400, statusText: "BAD_REQUEST" },
    });

    const result = await addPasskey();
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.cancelled).toBe(false);
      expect(result.message).toBe("authenticator not supported");
    }
  });
});
