// @vitest-environment jsdom
//
// The administration copy: the host administrator's section is named for the
// role (not for the person's own Account row), its description and the activity
// vocabulary are translated in all nine locales, and the per-account action
// says "Issue setup code" / "Instructions" instead of "Set up" / "description".
import { describe, expect, it } from "vitest";

import de from "@/i18n/locales/de.json";
import en from "@/i18n/locales/en.json";
import es from "@/i18n/locales/es.json";
import fr from "@/i18n/locales/fr.json";
import ja from "@/i18n/locales/ja.json";
import ko from "@/i18n/locales/ko.json";
import ptBR from "@/i18n/locales/pt-BR.json";
import zhCN from "@/i18n/locales/zh-CN.json";
import zhTW from "@/i18n/locales/zh-TW.json";
import { SETTINGS_SECTION_META } from "@/components/settingsSections";
import { ACTION_LABELS } from "./AdminActivityPanel";

type Catalog = Record<string, string>;

const LOCALES: Record<string, Catalog> = {
  de: de as Catalog,
  en: en as Catalog,
  es: es as Catalog,
  fr: fr as Catalog,
  ja: ja as Catalog,
  ko: ko as Catalog,
  "pt-BR": ptBR as Catalog,
  "zh-CN": zhCN as Catalog,
  "zh-TW": zhTW as Catalog,
};

/** Everything the administration screens show that is new or retranslated. */
const NEW_MESSAGES = [
  "Administration",
  "People, apps and recent activity on this host.",
  "Issue setup code",
  "Host CLI",
  "Sign-in email address",
  "Sign-in codes are sent to this address. The first sign-in uses the link and code shown after the account is created.",
  "{{value0}} gets an account for {{value1}} (created if missing)",
  "{{value0}} gets an account with the username {{value1}} (created if missing)",
  "{{value0}} gets no automatic account (only {{value1}} addresses). An administrator assigns one.",
  "Give this link and code to the person ({{value0}}). It is shown once and is not stored on this device.",
  ...Object.values(ACTION_LABELS),
];

describe("administration copy", () => {
  it("names the administrator's section for the role, not for its list", () => {
    expect(SETTINGS_SECTION_META.admin.title).toBe("Administration");
    expect(SETTINGS_SECTION_META.admin.desc).toBe(
      "People, apps and recent activity on this host.",
    );
    // The person's own row keeps the singular name.
    expect(SETTINGS_SECTION_META.profile.title).toBe("Account");
  });

  it("catalogues every new message in all nine locales", () => {
    for (const [locale, messages] of Object.entries(LOCALES)) {
      for (const message of NEW_MESSAGES) {
        expect(messages[message], locale + ": " + message).toBeTypeOf("string");
        expect(messages[message].trim().length, locale + ": " + message).toBeGreaterThan(0);
      }
    }
    expect(Object.keys(LOCALES)).toHaveLength(9);
  });

  it("replaces the old wording instead of adding beside it", () => {
    for (const [locale, messages] of Object.entries(LOCALES)) {
      expect(messages["Set up"], locale).toBeUndefined();
      expect(messages["Automation"], locale).toBeUndefined();
      // The code is handed to the person, not mailed to the address.
      expect(
        messages[
          "Send this link and code to {{value0}}. It is shown once and is not stored on this device."
        ],
        locale,
      ).toBeUndefined();
    }
    // Japanese: the host administrator manages a host, gives instructions and
    // issues a setup code — not a description or a vague "setup".
    expect(ja["Administration"]).toBe("管理");
    expect(ja["People, apps and recent activity on this host."]).toBe(
      "このホストの人、アプリ、最近の操作。",
    );
    expect(ja["Instructions"]).toBe("指示");
    expect(ja["Instructions are at most 32 KiB."]).toBe("指示は32 KiB以内です。");
    expect(ja["This account has instructions."]).toBe("このアカウントには指示があります。");
    expect(ja["Clear instructions"]).toBe("指示をクリア");
    expect(ja["Issue setup code"]).toBe("設定のコードを発行");
    expect(ja["Host CLI"]).toBe("ホストの CLI");
    expect(ja["Sign-in email address"]).toBe("サインインに使うメールアドレス");
    expect(
      ja[
        "Give this link and code to the person ({{value0}}). It is shown once and is not stored on this device."
      ],
    ).toBe(
      "このリンクとコードを本人（{{value0}}）に渡してください。表示はこの1回だけで、この端末にも保存されません。",
    );
  });

  it("reads every recorded action as a label", () => {
    const required: Record<string, string> = {
      "user.set_instructions": "Changed instructions",
      "user.create": "Created an account",
      "user.issue_setup_code": "Issued a setup code",
      "user.setup_code_used": "Used a setup code",
      "library.set_sources": "Changed additional sources",
      "organization.add_member": "Added a member to a team",
    };
    for (const [code, label] of Object.entries(required)) {
      expect(ACTION_LABELS[code], code).toBe(label);
    }
    for (const [locale, messages] of Object.entries(LOCALES)) {
      for (const label of Object.values(ACTION_LABELS)) {
        expect(messages[label], locale + ": " + label).toBeTypeOf("string");
      }
    }
  });
});
