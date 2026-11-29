// @vitest-environment jsdom
import { act } from "react-dom/test-utils";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { AppIcon, resetIconMemoryForTests } from "./AppIcon";

const host = document.createElement("div");
const root = createRoot(host);
afterEach(() => { act(() => root.render(null)); resetIconMemoryForTests(); });

describe("app icon fallback", () => {
  it("falls from a broken personal image to publisher artwork, then to initials", () => {
    act(() => root.render(<AppIcon name="Task Board" seed="compute-1" imageUrl="/private.png" listingIconUrl="/publisher.png" />));
    expect(host.querySelector("img")?.getAttribute("src")).toBe("/private.png");
    act(() => host.querySelector("img")!.dispatchEvent(new Event("error")));
    expect(host.querySelector("img")?.getAttribute("src")).toBe("/publisher.png");
    act(() => host.querySelector("img")!.dispatchEvent(new Event("error")));
    expect(host.querySelector("img")).toBeNull();
    expect(host.querySelector(".app-icon")?.textContent).toBe("TB");
  });
  it("keeps an explicitly chosen glyph and uses consistent initials across surfaces", () => {
    act(() => root.render(<><AppIcon name="Notes" seed="listing" /><AppIcon name="Notes" seed="compute" /><AppIcon name="Notes" seed="compute" glyph="😎" listingIconUrl="/publisher.png" /></>));
    const icons = host.querySelectorAll<HTMLElement>(".app-icon");
    expect(icons[0].textContent).toBe("NO");
    expect(icons[0].style.backgroundColor).toBe(icons[1].style.backgroundColor);
    expect(icons[2].textContent).toBe("😎");
    expect(host.querySelector("img")).toBeNull();
  });
});
