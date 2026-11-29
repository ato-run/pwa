// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { supportsPasskeys } from "./passkeySupport";
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });
describe("passkey capability", () => {
  it("allows security keys and other devices without a platform authenticator", () => {
    vi.stubGlobal("isSecureContext", true);
    class Credential { static isUserVerifyingPlatformAuthenticatorAvailable = vi.fn().mockResolvedValue(false); }
    vi.stubGlobal("PublicKeyCredential", Credential);
    vi.stubGlobal("navigator", { credentials: { get: vi.fn(), create: vi.fn() } });
    expect(supportsPasskeys()).toBe(true);
    expect(Credential.isUserVerifyingPlatformAuthenticatorAvailable).not.toHaveBeenCalled();
  });
});

import { supportsConditionalPasskeys } from "./passkeySupport";
describe("conditional mediation capability", () => {
  it.each([true, false])("awaits detection and preserves its receiver (%s)", async available => {
    vi.stubGlobal("isSecureContext", true);
    class Credential {
      static async isConditionalMediationAvailable() { expect(this).toBe(Credential); return available; }
    }
    vi.stubGlobal("PublicKeyCredential", Credential);
    vi.stubGlobal("navigator", { credentials: { get: vi.fn(), create: vi.fn() } });
    await expect(supportsConditionalPasskeys()).resolves.toBe(available);
  });
  it.each(["insecure", "missing-api", "missing-method", "rejected"])("returns false for %s", async condition => {
    vi.stubGlobal("isSecureContext", condition !== "insecure");
    vi.stubGlobal("PublicKeyCredential", condition === "missing-api" ? undefined : class {
      static isConditionalMediationAvailable = condition === "missing-method" ? undefined : vi.fn().mockRejectedValue(new Error("unavailable"));
    });
    vi.stubGlobal("navigator", { credentials: { get: vi.fn(), create: vi.fn() } });
    await expect(supportsConditionalPasskeys()).resolves.toBe(false);
  });
});
