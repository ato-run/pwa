// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import AccountDataActions from "./AccountDataActions";
import AccountEmailEditor from "./AccountEmailEditor";
import * as api from "../../api/accountManagementClient";
vi.mock("../../api/accountManagementClient", () => ({
  startAccountVerification: vi.fn(),
  sendAccountCode: vi.fn(),
  verifyAccountCode: vi.fn(),
  downloadAccountExport: vi.fn(),
  deleteAccount: vi.fn(),
  previewAccountDeletion: vi.fn(),
  sendNewEmailCode: vi.fn(),
  commitNewEmail: vi.fn(),
}));
let container: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
beforeEach(() => {
  vi.resetAllMocks();
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  vi.mocked(api.previewAccountDeletion).mockResolvedValue({
    apps: 2,
    blockers: [],
  });
  vi.mocked(api.startAccountVerification).mockResolvedValue({
    challenge_id: "challenge",
  });
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});
const button = (text: string) =>
  Array.from(container.querySelectorAll("button")).find(
    (b) => b.textContent?.replace(/\s+/g, " ").trim() === text,
  )!;
const click = async (text: string) => act(async () => button(text).click());
async function fill(selector: string, value: string) {
  await act(async () => {
    const input = container.querySelector<HTMLInputElement>(selector)!;
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
describe("account management controls", () => {
  it("requires typed confirmation and an action-bound email proof before deleting", async () => {
    const onDeleted = vi.fn();
    await act(async () =>
      root.render(
        <AccountDataActions email="test@example.test" onDeleted={onDeleted} />,
      ),
    );
    await click("Delete account");
    expect(button("Send verification code").disabled).toBe(true);
    await fill("#account-delete-confirmation", "DELETE");
    await click("Send verification code");
    expect(api.startAccountVerification).toHaveBeenCalledWith("delete_account");
    expect(api.deleteAccount).not.toHaveBeenCalled();
    await fill("#account-data-code", "123456");
    await click("Permanently delete account");
    expect(api.verifyAccountCode).toHaveBeenCalledWith("challenge", "123456");
    expect(api.deleteAccount).toHaveBeenCalledWith("challenge");
    expect(onDeleted).toHaveBeenCalledOnce();
  });
  it("does not send a code or delete when a subscription blocks deletion", async () => {
    vi.mocked(api.previewAccountDeletion).mockResolvedValue({
      apps: 2,
      blockers: ["subscription"],
    });
    await act(async () =>
      root.render(
        <AccountDataActions email="test@example.test" onDeleted={vi.fn()} />,
      ),
    );
    await click("Delete account");
    expect(container.textContent).toContain("Cancel your Cloud subscription");
    expect(button("Send verification code").disabled).toBe(true);
    expect(api.deleteAccount).not.toHaveBeenCalled();
  });
  it("leaves the account intact when verification fails", async () => {
    vi.mocked(api.verifyAccountCode).mockRejectedValue(
      new Error("Incorrect code"),
    );
    await act(async () =>
      root.render(
        <AccountDataActions email="test@example.test" onDeleted={vi.fn()} />,
      ),
    );
    await click("Export account data");
    await click("Send verification code");
    await fill("#account-data-code", "000000");
    await click("Verify and download");
    expect(container.textContent).toContain("Incorrect code");
    expect(api.downloadAccountExport).not.toHaveBeenCalled();
  });
  it("verifies both email addresses and only refreshes after commit", async () => {
    const onChanged = vi.fn();
    vi.mocked(api.commitNewEmail).mockResolvedValue({
      email: "new@example.test",
    });
    await act(async () =>
      root.render(
        <AccountEmailEditor email="old@example.test" onChanged={onChanged} />,
      ),
    );
    await click("Change email");
    await fill("#account-new-email", "new@example.test");
    await click("Send verification code");
    await fill("#account-email-code", "123456");
    await click("Verify and send to new email");
    expect(api.sendNewEmailCode).toHaveBeenCalledWith(
      "challenge",
      "new@example.test",
    );
    expect(onChanged).not.toHaveBeenCalled();
    await fill("#account-email-code", "123456");
    await click("Verify and change email");
    expect(onChanged).toHaveBeenCalledOnce();
    expect(container.textContent).toContain("Email changed");
  });
});
