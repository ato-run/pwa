import { describe, expect, it, vi } from "vitest";
vi.mock("../app/connection", () => ({ accountApiBase: () => "https://api.test", fetchWithConnectionAuth: (input: RequestInfo | URL, init: RequestInit | undefined, fetchImpl?: typeof fetch) => (fetchImpl ?? fetch)(input, init) }));
import { fetchLoginMethods } from "./loginMethodsClient";

describe("login method lookup", () => {
  it.each([{}, { methods: null }, { methods: [{ kind: "passkey" }] }, { methods: [{ kind: "unknown", id: "u" }] }])("rejects malformed responses instead of reporting no passkeys: %j", async body => {
    const fetcher = vi.fn().mockResolvedValue(new Response(JSON.stringify(body)));
    await expect(fetchLoginMethods(fetcher)).rejects.toThrow();
  });
  it("accepts a real empty methods list", async () => {
    await expect(fetchLoginMethods(vi.fn().mockResolvedValue(new Response('{"methods":[]}')))).resolves.toEqual([]);
  });
});
