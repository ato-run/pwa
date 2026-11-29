import { accountApiBase, withConnectionAuth } from "../app/connection";
export class AccountManagementError extends Error {
  constructor(
    public code: string,
    public status: number,
  ) {
    super(accountErrorMessage(code));
  }
}
function accountErrorMessage(code: string) {
  if (code === "account_export_requires_resource_support")
    return "Some apps in this account are not yet supported by account export. No incomplete archive was downloaded. Use the Contact link for help.";
  if (code === "export_too_large")
    return "This archive exceeds the 32 MB download limit. Nothing was exported. Use individual app exports or the Contact link for a larger archive.";
  if (code === "live_state_export_required")
    return "An app uses live room or filesystem data. Export that app’s state before requesting an account archive.";
  if (code === "export_object_missing")
    return "Some app files are temporarily unavailable. No incomplete archive was downloaded. Try again later.";
  if (code === "too_many_attempts")
    return "Too many incorrect codes. Request a new code.";
  if (code.startsWith("delete_requires_"))
    return "This account has resources that must be resolved before it can be deleted. Review the account deletion details.";
  if (code === "email_taken") return "That email is already in use.";
  if (code === "rate_limited")
    return "Too many attempts. Wait a moment and try again.";
  if (code === "wrong_code" || code === "invalid_code")
    return "That code is incorrect. Try again.";
  if (["expired", "no_challenge", "step_up_required_first"].includes(code))
    return "This verification expired. Start again.";
  if (code === "auth_required" || code === "no_session")
    return "Sign in again to continue.";
  return "Couldn’t complete this request. Please try again.";
}
async function request<T>(
  path: string,
  body?: unknown,
  method = "POST",
): Promise<T> {
  const response = await fetch(
    `${accountApiBase()}/v1/account${path}`,
    withConnectionAuth({
      method,
      headers: { "Content-Type": "application/json" },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    }),
  );
  const data = await response.json().catch(() => ({}));
  if (!response.ok)
    throw new AccountManagementError(
      data.error ?? "request_failed",
      response.status,
    );
  return data as T;
}
export const startAccountVerification = (
  purpose: "change_recovery_email" | "delete_account" | "export_account",
) => request<{ challenge_id: string }>("/step-up/start", { purpose });
export const sendAccountCode = (challenge_id: string) =>
  request("/step-up/send-otp", { challenge_id });
export const verifyAccountCode = (challenge_id: string, code: string) =>
  request("/step-up/verify", { challenge_id, code });
export const sendNewEmailCode = (challenge_id: string, new_email: string) =>
  request("/recovery-email/send-otp", { challenge_id, new_email });
export const commitNewEmail = (challenge_id: string, code: string) =>
  request<{ email: string }>("/recovery-email/commit", { challenge_id, code });
export async function uploadAccountImage(
  file: File,
): Promise<{ image: string }> {
  const response = await fetch(
    `${accountApiBase()}/v1/account/image`,
    withConnectionAuth({
      method: "PUT",
      headers: { "Content-Type": file.type },
      body: file,
    }),
  );
  const data = await response.json();
  if (!response.ok)
    throw new Error(
      data.message ?? "Couldn’t save your profile picture. Try again.",
    );
  return data;
}
export const removeAccountImage = () => request("/image", undefined, "DELETE");
export const previewAccountDeletion = () =>
  request<{ apps: number; blockers: string[] }>(
    "/deletion-preview",
    undefined,
    "GET",
  );
export const deleteAccount = (challenge_id: string) =>
  request<{ status: string }>("/delete", {
    challenge_id,
    confirmation: "DELETE",
  });
export async function downloadAccountExport() {
  const response = await fetch(
    `${accountApiBase()}/v1/account/export`,
    withConnectionAuth({ method: "POST" }),
  );
  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    throw new AccountManagementError(
      data.error ?? "request_failed",
      response.status,
    );
  }
  if (!response.headers.get("content-type")?.includes("application/zip"))
    throw new Error("The export could not be downloaded. Start again.");
  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = "ato-account-export.zip";
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
