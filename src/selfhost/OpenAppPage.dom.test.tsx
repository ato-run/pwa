// @vitest-environment jsdom
import { act } from "react-dom/test-utils";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";

const list = vi.hoisted(() => vi.fn());
vi.mock("@/components/personal-apps/computeClient", () => ({ listPersonalApps: list }));
import OpenAppPage from "./OpenAppPage";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const host = document.createElement("div");
const root = createRoot(host);
const apps = [
  { instance_id: "cinst/1", host_slug: "mail", display_name: "Mail", role: "owner" },
  { instance_id: "cinst_2", host_slug: "shared", display_name: "Shared", role: "editor" },
];
async function open(search: string) {
  window.history.replaceState(null, "", "/apps/open" + search);
  await act(async () => { root.render(<OpenAppPage />); });
}
afterEach(() => { act(() => root.render(null)); list.mockReset(); });

describe("self-hosted Open page", () => {
  it("offers the Library's form POST for the owner's app with that host, into a new tab", async () => {
    list.mockResolvedValue({ instances: apps });
    await open("?host=mail&ticket=ignored");
    const form = host.querySelector("form")!;
    expect(form.method).toBe("post");
    expect(form.getAttribute("action")).toBe("/v1/selfhost/surfaces/cinst%2F1/open");
    // The same new browsing context as every other self-hosted entry point:
    // the browser makes the navigation, and the app cannot reach this page.
    expect(form.getAttribute("target")).toBe("_blank");
    expect(form.getAttribute("rel")).toContain("noopener");
    expect(form.querySelectorAll("input")).toHaveLength(0);
    expect(form.querySelector("button")?.textContent).toBe("Open");
    expect(form.querySelector("button")?.getAttribute("type")).toBe("submit");
    expect(host.textContent).toContain("Mail");
  });

  it("offers nothing for an unknown host or an app the person does not own", async () => {
    list.mockResolvedValue({ instances: apps });
    for (const search of ["?host=absent", "?host=shared"]) {
      await open(search);
      expect(host.querySelector("form")).toBeNull();
      expect(host.textContent).toContain("This app isn't available.");
    }
  });

  it("does not look anything up for a value that is not a host label", async () => {
    for (const search of ["", "?host=", "?host=Mail", "?host=a.b", "?host=../x", "?host=-a"]) {
      await open(search);
      expect(host.querySelector("form")).toBeNull();
      expect(host.textContent).toContain("This app isn't available.");
    }
    expect(list).not.toHaveBeenCalled();
  });
});
