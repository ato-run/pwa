import { describe, expect, it, vi } from "vitest";
const pending = vi.hoisted(() => {
  let release: (messages: { default: Record<string, string> }) => void = () => {};
  const promise = new Promise<{ default: Record<string, string> }>((resolve) => { release = resolve; });
  return { promise, release };
});
vi.mock("./locales/ko.json", () => pending.promise);
vi.mock("./locales/de.json", () => { throw new Error("chunk unavailable"); });
import { getLocale, setLocale } from "./locale";

describe("language chunk loading", () => {
  it("retains the current locale when a chunk fails", async () => {
    await setLocale("en");
    await expect(setLocale("de")).rejects.toThrow();
    expect(getLocale()).toBe("en");
  });
  it("does not commit a slower older selection", async () => {
    const earlier = setLocale("ko");
    await setLocale("en");
    pending.release({ default: { Settings: "설정" } });
    await earlier;
    expect(getLocale()).toBe("en");
  });
});
