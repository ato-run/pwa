// The connection prompt a person copies into their own AI ("Use with AI").
//
// It asks that AI to connect to this deployment's Ato MCP and to report what it
// can see. It carries no task and no credential: the prompt is plain text in a
// clipboard, so it must never grow a password, API key, OAuth token, ticket or
// cookie. The two bodies live here (ja/en) rather than in the UI dictionary,
// because they are product copy with a fixed structure, not labels.
import type { Locale } from "@/i18n/languages";

/** What this deployment resolved for external AI clients. */
export type AiConnectionSettings = {
  /** The deployment's management MCP endpoint (its API origin plus `/v1/mcp`). */
  mcpUrl: string;
  /** The deployment's name as its own UI states it, e.g. `ato.run`. */
  deploymentName: string;
};

/** The two things a person can connect from the product. */
export type AiConnectionTarget =
  | {
      kind: "app";
      /** The owner's name for the app. */
      appName: string;
      /** The Instance the AI should look for. */
      instanceId: string;
      /** The Instance's own address; null when the product has none. */
      appUrl: string | null;
    }
  | { kind: "account" };

/** C0 and C1 controls, DEL, and the Unicode line/paragraph separators. */
const CONTROL = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g;

/**
 * A value interpolated into the prompt. App names, deployment names and
 * addresses are inserted as plain text: a line break or control character
 * would let one value add a bullet or a second instruction, so it becomes a
 * space and runs of spaces collapse to one.
 */
export function plainPromptValue(value: string): string {
  return value.replace(CONTROL, " ").replace(/ {2,}/g, " ").trim();
}

/** The prompt follows the UI language: Japanese for `ja`, English otherwise. */
export function promptLanguage(locale: Locale): "ja" | "en" {
  return locale === "ja" ? "ja" : "en";
}

function appPromptJa(
  mcpUrl: string,
  appName: string,
  instanceId: string,
  appUrl: string,
): string {
  return `Ato上の次のアプリを、このAIセッションから利用できるようにしてください。

- Ato MCP：${mcpUrl}
- アプリ：${appName}
- Instance ID：${instanceId}
- アプリURL：${appUrl}

まずAto MCPが接続済みか確認してください。

未接続の場合、接続設定を操作できるなら公式の認証フローで接続してください。できなければ、私が設定するための具体的な手順を説明してください。

接続後、指定Instanceを特定し、利用できる操作・必要な権限を確認してください。

接続状態と操作可能な範囲を報告してください。

まだアプリを操作しないでください。タスクはこの後に指示します。`;
}

function accountPromptJa(mcpUrl: string, deploymentName: string): string {
  return `このAIセッションから、私のAto環境を利用できるようにしてください。

- Ato MCP：${mcpUrl}
- Ato環境：${deploymentName}

Ato MCPの接続状況を確認してください。

接続されていなければ、可能なら接続を設定してください。あなたに設定権限や接続機能がなければ、私が接続するための手順を案内してください。

接続後、利用可能なAtoのツールと、アクセスできるアプリ・データ・実行環境を確認してください。

必要な権限が不足している場合は、その内容と承認方法を説明してください。

準備状況を簡潔に報告してください。

具体的なタスクは次のメッセージで指示します。まだ変更操作は行わないでください。`;
}

function appPromptEn(
  mcpUrl: string,
  appName: string,
  instanceId: string,
  appUrl: string,
): string {
  return `Make the following app on Ato available from this AI session.

- Ato MCP: ${mcpUrl}
- App: ${appName}
- Instance ID: ${instanceId}
- App URL: ${appUrl}

First, check whether Ato MCP is already connected.

If it is not connected, connect through the official authentication flow if you can operate the connection settings. If you cannot, explain the specific steps for me to set it up.

After connecting, identify the specified Instance and review the available operations and required permissions.

Report the connection status and the scope of what you can operate.

Do not operate the app yet. I will give you the task after this.`;
}

function accountPromptEn(mcpUrl: string, deploymentName: string): string {
  return `Make my Ato environment available from this AI session.

- Ato MCP: ${mcpUrl}
- Ato environment: ${deploymentName}

Check the connection status of Ato MCP.

If it is not connected, set up the connection if you can. If you do not have the permission or the capability to connect, guide me through the steps to connect.

After connecting, review the Ato tools available to you and the apps, data, and execution environments you can access.

If any required permissions are missing, explain what they are and how to approve them.

Report your readiness briefly.

I will give you the specific task in the next message. Do not make any changes yet.`;
}

/**
 * The prompt for one target, in one language, with the deployment's resolved
 * values filled in. Values are sanitized first, so a name cannot break the
 * prompt's shape; a missing Instance address is stated as 「なし」/"none"
 * rather than invented.
 */
export function buildAiConnectionPrompt(
  settings: AiConnectionSettings,
  target: AiConnectionTarget,
  locale: Locale,
): string {
  const language = promptLanguage(locale);
  const mcpUrl = plainPromptValue(settings.mcpUrl);
  if (target.kind === "account") {
    const deploymentName = plainPromptValue(settings.deploymentName);
    return language === "ja"
      ? accountPromptJa(mcpUrl, deploymentName)
      : accountPromptEn(mcpUrl, deploymentName);
  }
  const appName = plainPromptValue(target.appName);
  const instanceId = plainPromptValue(target.instanceId);
  const appUrl = target.appUrl ? plainPromptValue(target.appUrl) : "";
  const appUrlValue = appUrl || (language === "ja" ? "なし" : "none");
  return language === "ja"
    ? appPromptJa(mcpUrl, appName, instanceId, appUrlValue)
    : appPromptEn(mcpUrl, appName, instanceId, appUrlValue);
}
