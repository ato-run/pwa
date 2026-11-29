// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import BindingRequirementsForm from "./BindingRequirementsForm";

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.restoreAllMocks();
});

function render(props: Parameters<typeof BindingRequirementsForm>[0]) {
  act(() => root.render(<BindingRequirementsForm {...props} />));
}

function passwordInputs(): HTMLInputElement[] {
  return Array.from(container.querySelectorAll<HTMLInputElement>('input[type="password"]'));
}

describe("BindingRequirementsForm", () => {
  it("shows one labelled field per verified Binding and submits the values once", () => {
    const onSubmit = vi.fn();
    render({
      requirements: [
        { id: "access_code", protocol: "ato.secret@1", required: true, label: "Access code" },
        { id: "refresh_token", protocol: "ato.secret-refresh@1", required: true },
      ],
      onSubmit,
      onCancel: vi.fn(),
    });
    expect(container.textContent).toContain("Access code");
    // No server-provided label falls back to the verified id.
    expect(container.textContent).toContain("refresh_token");
    expect(passwordInputs()).toHaveLength(2);
    const submit = container.querySelector<HTMLButtonElement>('button[type="submit"]')!;
    expect(submit.disabled).toBe(true);

    for (const [index, value] of ["code-value", "token-value"].entries()) {
      const input = passwordInputs()[index];
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
      act(() => {
        setter.call(input, value);
        input.dispatchEvent(new Event("input", { bubbles: true }));
      });
    }
    expect(container.querySelector<HTMLButtonElement>('button[type="submit"]')!.disabled).toBe(false);
    act(() => {
      container.querySelector("form")!.dispatchEvent(
        new Event("submit", { bubbles: true, cancelable: true }),
      );
    });
    expect(onSubmit).toHaveBeenCalledWith({
      access_code: "code-value",
      refresh_token: "token-value",
    });
    // The component keeps no copy of the values after handing them over.
    expect(passwordInputs().every((input) => input.value === "")).toBe(true);
  });

  it("never writes a value to the URL or storage and cancels without submitting", () => {
    const onSubmit = vi.fn();
    const onCancel = vi.fn();
    render({
      requirements: [{ id: "api_key", protocol: "ato.secret@1", required: true }],
      onSubmit,
      onCancel,
    });
    const input = passwordInputs()[0];
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    act(() => {
      setter.call(input, "super-secret");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(window.location.search).toBe("");
    expect(window.location.hash).toBe("");
    expect(JSON.stringify({ ...localStorage })).not.toContain("super-secret");
    act(() => {
      container.querySelectorAll<HTMLButtonElement>("button")[1].click();
    });
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onSubmit).not.toHaveBeenCalled();
  });
});
