// @vitest-environment jsdom
//
// E2E UI operation for the managed-runner dev substrate (#593 Phase 8).
//
// The PWA opens the managed run's `user_visible_url`, which ato-api serves as a
// static smoke app (src/services/managed_runner_app_html.ts in ato-api). This
// test executes that app's exact markup + increment script in a real DOM and
// performs the visible operation: click #increment and assert #count goes 0 → 1.
//
// The markup/script below mirror ato-api's `renderManagedRunnerSmokeApp`; the
// served artifact's structure is independently guarded by ato-api's
// `run_managed_runner_dev_session_operation_html_contains_increment_button`.
import { describe, it, expect, beforeEach } from "vitest";

// The exact interactive body of the served managed-runner smoke app.
const SMOKE_APP_BODY =
  '<button id="increment" type="button">Increment</button>' +
  '<output id="count">0</output>';

// The exact inline script ato-api serves (inline scripts assigned via innerHTML
// do not auto-run in jsdom, so we execute the identical source explicitly).
const SMOKE_APP_SCRIPT =
  'document.querySelector("#increment").addEventListener("click", function () {' +
  '  var out = document.querySelector("#count");' +
  "  out.textContent = String(Number(out.textContent) + 1);" +
  "});";

describe("managed runner smoke app — UI operation", () => {
  beforeEach(() => {
    document.body.innerHTML = SMOKE_APP_BODY;
    // Run the served app's wiring script against the real DOM.
    new Function(SMOKE_APP_SCRIPT)();
  });

  it("managed_runner_smoke_app_increment_changes_count_from_0_to_1", () => {
    const button = document.querySelector("#increment") as HTMLButtonElement;
    const count = document.querySelector("#count") as HTMLOutputElement;
    expect(button).not.toBeNull();
    expect(count.textContent).toBe("0");

    button.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(count.textContent).toBe("1");
  });

  it("managed_runner_smoke_app_increment_is_repeatable", () => {
    const button = document.querySelector("#increment") as HTMLButtonElement;
    const count = document.querySelector("#count") as HTMLOutputElement;
    button.click();
    button.click();
    button.click();
    expect(count.textContent).toBe("3");
  });
});
