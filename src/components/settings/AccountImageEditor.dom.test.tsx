// @vitest-environment jsdom
/**
 * The profile-picture editor's feedback.
 *
 * The crop dialog covers the page on a phone, so a failed encode must be
 * reported INSIDE the dialog (`role="alert"`) with the dialog still open, and
 * a success must close the dialog and show the saved notice under the picture
 * (scrolled into view).
 */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import AccountImageEditor from "./AccountImageEditor";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const uploadAccountImage = vi.fn();
vi.mock("../../api/accountManagementClient", () => ({
  uploadAccountImage: (...args: unknown[]) => uploadAccountImage(...args),
  removeAccountImage: vi.fn(),
}));

const decodeIconImage = vi.fn();
const encodeIconFromCrop = vi.fn();
vi.mock("../iconUpload/iconPipeline", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("../iconUpload/iconPipeline")>();
  return {
    ...actual,
    decodeIconImage: (...args: unknown[]) => decodeIconImage(...args),
    encodeIconFromCrop: (...args: unknown[]) => encodeIconFromCrop(...args),
  };
});

vi.mock("../iconUpload/IconCropDialog", () => ({
  default: function MockCropDialog({
    error,
    confirming,
    onConfirm,
    onCancel,
  }: {
    error?: string;
    confirming?: boolean;
    onConfirm: (crop: { x: number; y: number; size: number }) => void;
    onCancel: () => void;
  }) {
    return (
      <div role="dialog">
        {error ? <p role="alert">{error}</p> : null}
        <button
          type="button"
          disabled={confirming}
          onClick={() => onConfirm({ x: 0, y: 0, size: 512 })}
        >
          Use this profile picture
        </button>
        <button type="button" disabled={confirming} onClick={onCancel}>
          Cancel
        </button>
      </div>
    );
  },
}));

let container: HTMLDivElement;
let root: Root | null = null;
const changed = vi.fn();

async function mount(): Promise<void> {
  container = document.createElement("div");
  document.body.appendChild(container);
  await act(async () => {
    root = createRoot(container);
    root.render(
      <AccountImageEditor image={null} name="Alice" onChanged={changed} />,
    );
  });
}

async function pickPhoto(): Promise<void> {
  const input = container.querySelector<HTMLInputElement>(
    '.account-picture-editor input[type="file"]',
  );
  if (!input) throw new Error("no picture picker");
  await act(async () => {
    Object.defineProperty(input, "files", {
      configurable: true,
      value: [new File(["photo"], "photo.png", { type: "image/png" })],
    });
    input.dispatchEvent(new Event("change", { bubbles: true }));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

async function waitForDialog(): Promise<HTMLDivElement> {
  for (let attempt = 0; attempt < 20; attempt++) {
    const dialog = container.querySelector<HTMLDivElement>('[role="dialog"]');
    if (dialog) return dialog;
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
  throw new Error("crop dialog did not open");
}

async function click(containerWithButton: ParentNode, text: string): Promise<void> {
  const button = Array.from(
    containerWithButton.querySelectorAll("button"),
  ).find((element) => element.textContent?.trim() === text);
  if (!button) throw new Error("no button " + text);
  await act(async () => {
    button.click();
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  uploadAccountImage.mockResolvedValue({
    image: "/v1/account-images/u1/i1",
  });
  decodeIconImage.mockResolvedValue({
    image: {},
    width: 800,
    height: 600,
    cleanup: vi.fn(),
  });
  encodeIconFromCrop.mockResolvedValue(
    new File(["icon"], "icon.jpg", { type: "image/jpeg" }),
  );
  URL.createObjectURL = vi.fn(() => "blob:photo");
  URL.revokeObjectURL = vi.fn();
});

afterEach(async () => {
  await act(async () => {
    root?.unmount();
  });
  root = null;
  container?.remove();
});

describe("profile picture editor feedback", () => {
  it("shows an encode failure inside the crop dialog and keeps it open", async () => {
    encodeIconFromCrop.mockRejectedValue(
      new Error(
        "That picture stays too big even after shrinking. Try a simpler image.",
      ),
    );
    await mount();
    await pickPhoto();
    const dialog = await waitForDialog();
    await click(dialog, "Use this profile picture");

    // The dialog is what a phone shows, so the message must be in it.
    expect(container.querySelector('[role="dialog"]')).not.toBeNull();
    const alert = container.querySelector(
      '[role="dialog"] [role="alert"]',
    );
    expect(alert?.textContent).toContain("too big");
    expect(uploadAccountImage).not.toHaveBeenCalled();
  });

  it("closes the dialog and shows the saved notice on success", async () => {
    await mount();
    await pickPhoto();
    const dialog = await waitForDialog();
    await click(dialog, "Use this profile picture");

    expect(uploadAccountImage).toHaveBeenCalledOnce();
    expect(container.querySelector('[role="dialog"]')).toBeNull();
    expect(container.querySelector('[role="status"]')?.textContent).toContain(
      "Profile picture saved.",
    );
    expect(
      container.querySelector(".account-picture-preview img")?.getAttribute("src"),
    ).toBe("/v1/account-images/u1/i1");
  });
});
