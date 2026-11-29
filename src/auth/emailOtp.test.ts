import { describe, it, expect, vi, beforeEach } from "vitest";

// Mock at the module boundary so the real better-auth singleton is never
// constructed (same convention as passkey.test.ts).
vi.mock("./accountAuthClient", () => ({
  accountAuthClient: {
    emailOtp: { sendVerificationOtp: vi.fn() },
    signIn: { emailOtp: vi.fn() },
  },
}));
vi.mock("./accountSession", () => ({ fetchAccountSession: vi.fn() }));

import { accountAuthClient } from "./accountAuthClient";
import { fetchAccountSession } from "./accountSession";
import { sendEmailOtp, verifyEmailOtp } from "./emailOtp";

const sendMock = accountAuthClient.emailOtp.sendVerificationOtp as ReturnType<typeof vi.fn>;
const verifyMock = accountAuthClient.signIn.emailOtp as ReturnType<typeof vi.fn>;
const sessionMock = fetchAccountSession as ReturnType<typeof vi.fn>;

beforeEach(() => {
  sendMock.mockReset();
  verifyMock.mockReset();
  sessionMock.mockReset();
});

describe("sendEmailOtp", () => {
  it("sends type=sign-in + turnstile_token with a normalized email, returns ok", async () => {
    sendMock.mockResolvedValue({ data: { success: true }, error: null });
    const result = await sendEmailOtp({ email: "  User@Example.COM ", turnstileToken: "tk-1" });
    expect(result.ok).toBe(true);
    expect(sendMock).toHaveBeenCalledWith({
      email: "user@example.com",
      type: "sign-in",
      turnstile_token: "tk-1",
    });
  });

  it("omits turnstile_token entirely when no challenge token is supplied", async () => {
    sendMock.mockResolvedValue({ data: { success: true }, error: null });
    const result = await sendEmailOtp({ email: "  User@Example.COM " });
    expect(result.ok).toBe(true);
    expect(sendMock).toHaveBeenCalledWith({
      email: "user@example.com",
      type: "sign-in",
    });
    expect(sendMock.mock.calls[0][0]).not.toHaveProperty("turnstile_token");
  });

  it("maps 403 to a generic, retryable turnstile failure", async () => {
    sendMock.mockResolvedValue({ data: null, error: { status: 403 } });
    const result = await sendEmailOtp({ email: "a@b.com", turnstileToken: "tk" });
    expect(result).toEqual({ ok: false, reason: "turnstile", message: expect.any(String) });
  });

  it("maps 429 to rate_limited", async () => {
    sendMock.mockResolvedValue({ data: null, error: { status: 429 } });
    const result = await sendEmailOtp({ email: "a@b.com", turnstileToken: "tk" });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe("rate_limited");
  });

  it("maps 503 to unavailable", async () => {
    sendMock.mockResolvedValue({ data: null, error: { status: 503 } });
    const result = await sendEmailOtp({ email: "a@b.com", turnstileToken: "tk" });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe("unavailable");
  });

  it("maps the self-hosted 404 unknown_email body code to unknown_email", async () => {
    sendMock.mockResolvedValue({
      data: null,
      error: { status: 404, error: "unknown_email" },
    });
    const result = await sendEmailOtp({ email: "nobody@example.com" });
    expect(result).toEqual({
      ok: false,
      reason: "unknown_email",
      message: "No account uses this email address. Check the address and try again.",
    });
  });

  it("does not read a bare 404 as unknown_email — the body code decides", async () => {
    sendMock.mockResolvedValue({ data: null, error: { status: 404 } });
    const result = await sendEmailOtp({ email: "a@b.com" });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe("unknown");
  });

  it("does not read a 404 with an unrelated body code as unknown_email", async () => {
    sendMock.mockResolvedValue({
      data: null,
      error: { status: 404, error: "not_found" },
    });
    const result = await sendEmailOtp({ email: "a@b.com" });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe("unknown");
  });
});

describe("verifyEmailOtp", () => {
  const session = { user: { id: "u1", email: "a@b.com" }, expiresAt: null };

  it("returns the authoritative session on success", async () => {
    verifyMock.mockResolvedValue({ data: { token: "t", user: { id: "u1" } }, error: null });
    sessionMock.mockResolvedValue(session);
    const result = await verifyEmailOtp({ email: "A@B.com", otp: " 123456 " });
    expect(result).toEqual({ ok: true, session });
    // email normalized, otp trimmed.
    expect(verifyMock).toHaveBeenCalledWith({ email: "a@b.com", otp: "123456" });
  });

  it("maps INVALID_OTP to a generic invalid message (enumeration-safe)", async () => {
    verifyMock.mockResolvedValue({
      data: null,
      error: { status: 400, message: "Invalid OTP", code: "INVALID_OTP" },
    });
    const result = await verifyEmailOtp({ email: "a@b.com", otp: "000000" });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe("invalid");
  });

  it("maps USER_NOT_FOUND to the SAME generic invalid message (no oracle)", async () => {
    verifyMock.mockResolvedValue({
      data: null,
      error: { status: 400, message: "User not found", code: "USER_NOT_FOUND" },
    });
    const result = await verifyEmailOtp({ email: "a@b.com", otp: "000000" });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe("invalid");
  });

  it("maps OTP_EXPIRED to expired", async () => {
    verifyMock.mockResolvedValue({
      data: null,
      error: { status: 400, message: "otp expired" },
    });
    const result = await verifyEmailOtp({ email: "a@b.com", otp: "000000" });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe("expired");
  });

  it("maps TOO_MANY_ATTEMPTS (403) to too_many_attempts", async () => {
    verifyMock.mockResolvedValue({
      data: null,
      error: { status: 403, message: "Too many attempts" },
    });
    const result = await verifyEmailOtp({ email: "a@b.com", otp: "000000" });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe("too_many_attempts");
  });

  it("maps a 429 verify to rate_limited", async () => {
    verifyMock.mockResolvedValue({ data: null, error: { status: 429 } });
    const result = await verifyEmailOtp({ email: "a@b.com", otp: "000000" });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe("rate_limited");
  });

  it("treats a missing post-verify session as an unknown failure", async () => {
    verifyMock.mockResolvedValue({ data: { token: "t" }, error: null });
    sessionMock.mockResolvedValue(null);
    const result = await verifyEmailOtp({ email: "a@b.com", otp: "123456" });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe("unknown");
  });
});
