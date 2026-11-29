import { accountApiBase, fetchWithConnectionAuth } from "../app/connection";

const ACCOUNT_API_BASE = accountApiBase();

/**
 * Update the signed-in account's display name (`PATCH /v1/account/profile`).
 *
 * There is no user id in the call: the server takes the account from the
 * session cookie, so this can only ever edit your own profile. The email
 * address is deliberately not editable here — it is authentication state, and
 * changing it goes through the recovery-email flow under Sign-in & security.
 */
export async function updateAccountName(name: string): Promise<{ name: string }> {
  const res = await fetchWithConnectionAuth(
    `${ACCOUNT_API_BASE}/v1/account/profile`,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name }),
    });
  if (!res.ok) {
    const data = (await res.json().catch(() => ({}))) as {
      message?: string;
      error?: string;
    };
    if (res.status === 400) {
      throw new Error(
        data.message ?? "That name can't be used. Use 1–80 characters.",
      );
    }
    throw new Error(data.message ?? data.error ?? `HTTP ${res.status}`);
  }
  return res.json() as Promise<{ name: string }>;
}
