// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import { getLocale, registerCatalogs, setLocale, t } from "./locale";

beforeEach(async () => {
  localStorage.clear();
  await setLocale("en", false);
});

// Registration is per module instance, and this file is its own module graph:
// the extra catalogs below never affect the other i18n suites.
describe("registered catalogs", () => {
  it("merges a registered catalog with the core catalog when a language loads", async () => {
    await registerCatalogs({ ja: () => Promise.resolve({ "Registration probe": "登録プローブ" }) });
    await setLocale("ja", false);
    expect(t("Settings")).toBe("設定");
    expect(t("Registration probe")).toBe("登録プローブ");
  });

  it("applies a registration made after the active language loaded", async () => {
    await setLocale("ja", false);
    expect(t("Late registration probe")).toBe("Late registration probe");
    await registerCatalogs({ ja: () => Promise.resolve({ "Late registration probe": "後からの登録" }) });
    expect(getLocale()).toBe("ja");
    expect(t("Late registration probe")).toBe("後からの登録");
    expect(t("Settings")).toBe("設定");
  });

  it("reloads a registered language on its next selection", async () => {
    await setLocale("ko", false);
    await setLocale("en", false);
    await registerCatalogs({ ko: () => Promise.resolve({ "Cached reload probe": "다시 불러옴" }) });
    await setLocale("ko", false);
    expect(t("Cached reload probe")).toBe("다시 불러옴");
    expect(t("Settings")).not.toBe("Settings");
  });

  it("keeps the active language when a registered loader fails", async () => {
    await setLocale("fr", false);
    const settings = t("Settings");
    expect(settings).not.toBe("Settings");
    await expect(
      registerCatalogs({ fr: () => Promise.reject(new Error("chunk unavailable")) }),
    ).rejects.toThrow("chunk unavailable");
    expect(getLocale()).toBe("fr");
    expect(t("Settings")).toBe(settings);
  });

  it("does not commit a language whose registered loader fails", async () => {
    await registerCatalogs({ de: () => Promise.reject(new Error("chunk unavailable")) });
    await expect(setLocale("de", false)).rejects.toThrow("chunk unavailable");
    expect(getLocale()).toBe("en");
  });
});
