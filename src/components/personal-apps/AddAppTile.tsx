import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { ExternalLink, Plus } from "lucide-react";
import { t, useLocale } from "@/i18n/locale";
import { Message } from "@/i18n/Message";
import type { LibraryAddSource } from "./addAppSources";
import "./AddAppTile.css";

/**
 * The Library's add tile.
 *
 * One more tile in the person's own grid, drawn exactly like an app beside it
 * (the same `.app-tile-add` box, glyph and label rules the grid already had)
 * and always last: it is not an app, so it has no order of its own and cannot
 * be dragged.
 *
 * It carries the ways the host enabled to add an app. With one, tapping the
 * tile IS that way — no menu standing between somebody and the only thing
 * there is to do. With several, the tile opens the short menu of them, which
 * is also why the menu exists at all rather than a second row of buttons.
 */
export default function AddAppTile({
  sources,
  onImport,
}: {
  sources: readonly LibraryAddSource[];
  /** The installation's own import page — what "add" did before. */
  onImport: () => void;
}) {
  useLocale();
  const [menuOpen, setMenuOpen] = useState(false);
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  // While the menu is open: focus its first row, close on a click outside,
  // and let Escape close it from anywhere and put focus back on the tile.
  useEffect(() => {
    if (!menuOpen) return;
    menuRef.current
      ?.querySelector<HTMLElement>('[role="menuitem"]')
      ?.focus();
    const onPointerDown = (event: PointerEvent) => {
      if (!wrapperRef.current?.contains(event.target as Node)) {
        setMenuOpen(false);
      }
    };
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      setMenuOpen(false);
      buttonRef.current?.focus();
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [menuOpen]);

  // The menu is centred under the tile but is wider than it, so a tile in the
  // first or last column of a phone-width grid would push it past the screen
  // edge. Once it is drawn, measure it and move it back inside the viewport.
  const [menuShift, setMenuShift] = useState(0);
  useLayoutEffect(() => {
    if (!menuOpen) {
      setMenuShift(0);
      return;
    }
    const place = () => {
      const menu = menuRef.current;
      if (!menu) return;
      const margin = 12;
      const viewport = document.documentElement.clientWidth || window.innerWidth;
      const rect = menu.getBoundingClientRect();
      setMenuShift((current) => {
        const left = rect.left - current;
        const right = rect.right - current;
        if (left < margin) return margin - left;
        if (right > viewport - margin) return viewport - margin - right;
        return 0;
      });
    };
    place();
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
  }, [menuOpen]);

  if (sources.length === 0) return null;

  const face = (
    <>
      <span className="app-tile-add-glyph" aria-hidden="true">
        <Plus size={26} />
      </span>
      <span className="app-tile-name">{t("Add App")}</span>
    </>
  );

  // The one way there is: the tile is that action itself.
  if (sources.length === 1) {
    const [source] = sources;
    return (
      <div className="app-tile app-tile-add-wrap">
        {source.kind === "import" ? (
          <button type="button" className="app-tile-add" onClick={onImport}>
            {face}
          </button>
        ) : (
          <a
            className="app-tile-add"
            href={source.url}
            target="_blank"
            rel="noopener noreferrer"
          >
            {face}
          </a>
        )}
      </div>
    );
  }

  /** Arrow keys move between the menu's rows; Home/End go to the ends. */
  const onMenuKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const keys = ["ArrowDown", "ArrowUp", "Home", "End"];
    if (!keys.includes(event.key)) return;
    const rows = Array.from(
      menuRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [],
    );
    if (rows.length === 0) return;
    const current = rows.indexOf(document.activeElement as HTMLElement);
    let next = current;
    if (event.key === "ArrowDown") next = current < 0 ? 0 : (current + 1) % rows.length;
    else if (event.key === "ArrowUp") next = current <= 0 ? rows.length - 1 : current - 1;
    else if (event.key === "Home") next = 0;
    else next = rows.length - 1;
    event.preventDefault();
    rows[next]?.focus();
  };

  return (
    <div className="app-tile app-tile-add-wrap" ref={wrapperRef}>
      <button
        ref={buttonRef}
        type="button"
        className="app-tile-add"
        aria-label={t("Add App")}
        aria-haspopup="menu"
        aria-expanded={menuOpen}
        onClick={() => setMenuOpen((open) => !open)}
      >
        {face}
      </button>
      {menuOpen ? (
        <div
          ref={menuRef}
          className="app-tile-add-menu"
          style={menuShift ? { transform: `translateX(calc(-50% + ${menuShift}px))` } : undefined}
          role="menu"
          aria-label={t("Add App")}
          onKeyDown={onMenuKeyDown}
        >
          {sources.map((source) =>
            source.kind === "import" ? (
              <button
                key="import"
                type="button"
                role="menuitem"
                className="app-tile-add-menu-item"
                onClick={() => {
                  setMenuOpen(false);
                  onImport();
                }}
              >
                <span className="app-tile-add-menu-label">
                  <Message message={"Import"} />
                </span>
              </button>
            ) : (
              <a
                key={`link:${source.id}`}
                role="menuitem"
                className="app-tile-add-menu-item"
                href={source.url}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => setMenuOpen(false)}
              >
                <span className="app-tile-add-menu-label">{source.label}</span>
                <ExternalLink size={14} aria-hidden="true" />
              </a>
            ),
          )}
        </div>
      ) : null}
    </div>
  );
}
