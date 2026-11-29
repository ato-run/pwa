/**
 * The Explorer's row menu: a popover for a right-click or a row's ⋯ button,
 * and the same items as a bottom sheet on a phone.
 *
 * It is one component for both, so an item means the same thing wherever it is
 * opened. Keyboard: the menu is a menu role, arrow keys move through the items,
 * Escape closes it and puts focus back on the row it came from.
 */
import { useEffect, useRef } from "react";

/** One thing a menu offers. */
export type RowMenuItem = {
  label: string;
  danger?: boolean;
  onSelect: () => void;
};

/** Where a popover opens, in viewport coordinates. */
export type MenuAnchor = { x: number; y: number };

export function RowMenu({
  items,
  anchor,
  sheet = false,
  onClose,
  returnFocus,
}: {
  items: RowMenuItem[];
  anchor: MenuAnchor | null;
  /** A phone opens the menu as a bottom sheet over the screen. */
  sheet?: boolean;
  onClose: () => void;
  /** The row (or button) focus returns to when the menu closes. */
  returnFocus: HTMLElement | null;
}) {
  const menuRef = useRef<HTMLDivElement | null>(null);
  const closeRef = useRef(onClose);
  const focusRef = useRef(returnFocus);
  closeRef.current = onClose;
  focusRef.current = returnFocus;
  // A sheet opens under the finger of a long press. What that finger sends as
  // it lifts (a compatibility mousedown, and on some browsers a click) belongs
  // to the press that opened the sheet, so the sheet only answers once a new
  // touch, click or key begins.
  const armed = useRef(!sheet);

  useEffect(() => {
    if (!sheet) return;
    armed.current = false;
    const arm = () => {
      armed.current = true;
    };
    document.addEventListener("pointerdown", arm, true);
    document.addEventListener("keydown", arm, true);
    return () => {
      document.removeEventListener("pointerdown", arm, true);
      document.removeEventListener("keydown", arm, true);
    };
  }, [sheet]);

  useEffect(() => {
    menuRef.current
      ?.querySelector<HTMLButtonElement>('[role="menuitem"]')
      ?.focus();

    const move = (step: number, event: KeyboardEvent) => {
      const menu = menuRef.current;
      if (!menu) return;
      const entries = [
        ...menu.querySelectorAll<HTMLButtonElement>('[role="menuitem"]'),
      ];
      if (entries.length === 0) return;
      event.preventDefault();
      const index = entries.indexOf(
        document.activeElement as HTMLButtonElement,
      );
      const next =
        index < 0 ? 0 : (index + step + entries.length) % entries.length;
      entries[next]?.focus();
    };

    const close = () => {
      closeRef.current();
      focusRef.current?.focus?.();
    };

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        close();
        return;
      }
      if (event.key === "ArrowDown") move(1, event);
      else if (event.key === "ArrowUp") move(-1, event);
      else if (event.key === "Home" || event.key === "End") {
        const menu = menuRef.current;
        if (!menu) return;
        const entries = [
          ...menu.querySelectorAll<HTMLButtonElement>('[role="menuitem"]'),
        ];
        if (entries.length === 0) return;
        event.preventDefault();
        entries[event.key === "Home" ? 0 : entries.length - 1]?.focus();
      }
    };

    const onPointerDown = (event: MouseEvent) => {
      const menu = menuRef.current;
      if (menu && event.target instanceof Node && menu.contains(event.target)) {
        return;
      }
      closeRef.current();
    };

    document.addEventListener("keydown", onKeyDown);
    // A sheet closes from its backdrop's own handler; a popover closes on any
    // click that is not on it.
    if (!sheet) document.addEventListener("mousedown", onPointerDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("mousedown", onPointerDown);
    };
  }, [sheet]);

  const menu = (
    <div
      ref={menuRef}
      className={sheet ? "data-explorer-sheet" : "data-explorer-menu"}
      role="menu"
      style={!sheet && anchor ? { left: anchor.x, top: anchor.y } : undefined}
      onMouseDown={sheet ? (event) => event.stopPropagation() : undefined}
    >
      {items.map((item) => (
        <button
          key={item.label}
          type="button"
          role="menuitem"
          className={
            item.danger
              ? "data-explorer-menu-item data-explorer-menu-item--danger"
              : "data-explorer-menu-item"
          }
          onClick={() => {
            if (!armed.current) return;
            closeRef.current();
            item.onSelect();
          }}
        >
          {item.label}
        </button>
      ))}
    </div>
  );

  if (!sheet) return menu;
  return (
    <div
      className="data-explorer-sheet-backdrop"
      // A click, not a mousedown, and only once armed: lifting the finger of
      // the long press that opened the sheet lands on this backdrop and would
      // otherwise close the sheet the moment it appeared.
      onClick={(event) => {
        if (armed.current && event.target === event.currentTarget)
          closeRef.current();
      }}
    >
      {menu}
    </div>
  );
}
