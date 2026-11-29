import { t, useLocale } from "@/i18n/locale";
import { Message } from "@/i18n/Message";
import { useEffect, useRef, useState, type ReactNode, type Ref } from "react";
import {
  ArrowLeft,
  Boxes,
  ChevronRight,
  Languages,
  Library,
  LogOut,
  Monitor,
  Moon,
  Palette,
  Settings,
  Sparkles,
  Sun,
} from "lucide-react";
import { useThemePreference, type ThemePreference } from "@/theme/theme";
import type { AccountUser } from "@/auth/accountTypes";
import { LANGUAGES } from "@/i18n/languages";
import LanguageSelect from "@/i18n/LanguageSelect";
import { useExtensions } from "@/app/extensions/registry";
import type { Navigate, ShellHeaderHostProps } from "@/app/extensions/types";
import {
  AiPromptFeedback,
  useAiPromptCopy,
} from "@/components/aiConnection/AiPromptCopy";
import HeaderAction from "./HeaderAction";
import HeaderBrand from "./HeaderBrand";
import HeaderFrame from "./HeaderFrame";
import HeaderNavItem from "./HeaderNavItem";
// The header's layout and the account menu's, with the shared component that
// renders them: the hosted GalleryHeader and the self-hosted CoreHeader both
// use this module, and Discover (which used to carry these rules) is hosted-only.
import "./shell-nav.css";
import "./shell-account-menu.css";

const THEME_CHOICES: ReadonlyArray<{ value: ThemePreference; label: string; Icon: typeof Sun }> = [
  { value: "light", label: "Light", Icon: Sun },
  { value: "dark", label: "Dark", Icon: Moon },
  { value: "system", label: "System", Icon: Monitor },
];

type AccountSubmenu = "appearance" | "language" | null;

export type ShellHeaderProps = {
  onNavigate: Navigate;
  user?: AccountUser | null;
  onSignIn?: () => void;
  onSignOut?: () => void;
  className: string;
  headerRef?: Ref<HTMLElement>;
  scrollScreen?: string | null;
  /** Defaults to the home brand. */
  brand?: ReactNode;
  /** Primary navigation. */
  nav?: ReactNode;
  /** Controls left of the account control. */
  actions?: ReactNode;
  /** Rows under the identity, above Settings. */
  accountMenuItems?: (close: () => void) => ReactNode;
  /** Whether the account menu offers the core "Runners" row. Defaults to on. */
  showRunners?: boolean;
};

/**
 * The header every distribution shares: brand, primary navigation, actions
 * and the account control (identity, Settings, Runners, Appearance, Language,
 * Sign out). It knows no destination outside the core; a distribution fills
 * `nav`, `actions` and `accountMenuItems`.
 */
export function ShellHeader({
  onNavigate,
  user,
  onSignIn,
  onSignOut,
  className,
  headerRef,
  scrollScreen,
  brand,
  nav,
  actions,
  accountMenuItems,
  showRunners = true,
}: ShellHeaderProps) {
  const locale = useLocale();
  const aiPrompt = useAiPromptCopy();
  const [theme, setTheme] = useThemePreference();
  // The avatar menu is identity + account destinations + two setting
  // submenus. Creation and publications live in Studio, reached from the
  // header's Studio entry, so they are not repeated here.
  const [menuOpen, setMenuOpen] = useState(false);
  const [submenu, setSubmenu] = useState<AccountSubmenu>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!menuOpen) {
      setSubmenu(null);
      return;
    }
    const onPointerDown = (e: PointerEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        // Escape first backs out of a submenu, then closes the menu.
        if (submenu) setSubmenu(null);
        else setMenuOpen(false);
      }
    };
    window.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [menuOpen, submenu]);

  const currentTheme = THEME_CHOICES.find((choice) => choice.value === theme);
  const currentLanguage =
    LANGUAGES.find((language) => language.code === locale)?.name ?? locale;

  return (
    <HeaderFrame
      ref={headerRef}
      scrollScreen={scrollScreen}
      className={className}
      brand={brand ?? (
        <HeaderBrand className="gallery-header-brand" href={user ? undefined : "/"} onClick={() => onNavigate("/")} label={t("Home")} title={t("Home")} />
      )}
      nav={nav}
      actions={<>
        {actions}
        {user ? (
          <div className="run-overflow gallery-avatar-menu" ref={menuRef}>
            <button
              type="button"
              className="gallery-avatar-btn"
              aria-label={t("Account menu")}
              aria-haspopup="menu"
              aria-expanded={menuOpen}
              onClick={() => setMenuOpen((v) => !v)}
            >
              {user.image ? (
                <img src={user.image} alt="" />
              ) : (
                (user.name || user.email || "?").charAt(0).toUpperCase()
              )}
            </button>
            {menuOpen ? (
              <div className="run-overflow-menu gallery-account-menu" role="menu">
                {submenu === null ? (
                  <>
                    {/* Who you are signed in as, before anything you can do
                        about it — the menu is otherwise unlabelled verbs. */}
                    <div className="account-menu-identity">
                      <span className="account-menu-identity-avatar" aria-hidden="true">
                        {user.image ? <img src={user.image} alt="" /> : (user.name || user.email || "?").charAt(0).toUpperCase()}
                      </span>
                      <span className="account-menu-identity-text">
                        <span className="account-menu-identity-name">
                          {user.name || user.email || t("Signed in")}
                        </span>
                        {user.email && user.name ? (
                          <span className="account-menu-identity-email">
                            {user.email}
                          </span>
                        ) : null}
                      </span>
                    </div>
                    {accountMenuItems?.(() => setMenuOpen(false))}
                    {/* Every distribution's account menu offers the same
                        account connection prompt; a deployment without an AI
                        connection says so instead of copying. */}
                    <button
                      type="button"
                      role="menuitem"
                      className="run-overflow-item account-menu-item"
                      onClick={() => {
                        setMenuOpen(false);
                        aiPrompt.copyAccountPrompt();
                      }}
                    >
                      <Sparkles size={19} aria-hidden="true" />
                      <span className="account-menu-item-label"><Message message={"Use with AI"} /></span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      className="run-overflow-item account-menu-item"
                      onClick={() => {
                        setMenuOpen(false);
                        onNavigate("/settings");
                      }}
                    >
                      <Settings size={19} aria-hidden="true" />
                      <span className="account-menu-item-label"><Message message={"Settings"} /></span>
                      <ChevronRight size={16} className="account-menu-chevron" aria-hidden="true" />
                    </button>
                    {showRunners ? (
                      <button
                        type="button"
                        role="menuitem"
                        className="run-overflow-item account-menu-item"
                        onClick={() => {
                          setMenuOpen(false);
                          onNavigate("/runners");
                        }}
                      >
                        <Boxes size={19} aria-hidden="true" />
                        <span className="account-menu-item-label"><Message message={"Runners"} /></span>
                        <ChevronRight size={16} className="account-menu-chevron" aria-hidden="true" />
                      </button>
                    ) : null}
                    {/* Both settings open in place: the menu stays open, the
                        current value stays visible on the row. */}
                    <button
                      type="button"
                      role="menuitem"
                      className="run-overflow-item account-menu-item"
                      aria-haspopup="menu"
                      onClick={() => setSubmenu("appearance")}
                    >
                      <Palette size={19} aria-hidden="true" />
                      <span className="account-menu-item-label"><Message message={"Appearance"} /></span>
                      <span className="account-menu-value">{t(currentTheme?.label ?? "System")}</span>
                      <ChevronRight size={16} className="account-menu-chevron" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      className="run-overflow-item account-menu-item"
                      aria-haspopup="menu"
                      onClick={() => setSubmenu("language")}
                    >
                      <Languages size={19} aria-hidden="true" />
                      <span className="account-menu-item-label"><Message message={"Language"} /></span>
                      <span className="account-menu-value">{currentLanguage}</span>
                      <ChevronRight size={16} className="account-menu-chevron" aria-hidden="true" />
                    </button>
                    <div className="account-menu-separator" role="separator" />
                    <button
                      type="button"
                      role="menuitem"
                      className="run-overflow-item account-menu-item account-menu-item--danger"
                      onClick={() => {
                        setMenuOpen(false);
                        onSignOut?.();
                      }}
                    >
                      <LogOut size={19} aria-hidden="true" />
                      <span className="account-menu-item-label"><Message message={"Sign out"} /></span>
                    </button>
                  </>
                ) : submenu === "appearance" ? (
                  <>
                    <button
                      type="button"
                      role="menuitem"
                      className="run-overflow-item account-menu-item account-menu-back"
                      onClick={() => setSubmenu(null)}
                    >
                      <ArrowLeft size={19} aria-hidden="true" />
                      <span className="account-menu-item-label"><Message message={"Back"} /></span>
                    </button>
                    <div className="account-menu-separator" role="separator" />
                    <div className="account-menu-submenu" role="group" aria-label={t("Appearance")}>
                      {THEME_CHOICES.map(({ value, label, Icon }) => (
                        <button
                          key={value}
                          type="button"
                          role="menuitemradio"
                          aria-checked={theme === value}
                          className="run-overflow-item account-menu-item account-menu-theme"
                          onClick={() => setTheme(value)}
                        >
                          <Icon size={19} aria-hidden="true" />
                          <span className="account-menu-item-label">{t(label)}</span>
                          <span className="account-menu-theme-radio" aria-hidden="true" />
                        </button>
                      ))}
                    </div>
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      role="menuitem"
                      className="run-overflow-item account-menu-item account-menu-back"
                      onClick={() => setSubmenu(null)}
                    >
                      <ArrowLeft size={19} aria-hidden="true" />
                      <span className="account-menu-item-label"><Message message={"Back"} /></span>
                    </button>
                    <div className="account-menu-separator" role="separator" />
                    <div className="account-menu-language account-menu-submenu" role="group" aria-label={t("Language")}>
                      <LanguageSelect compact />
                    </div>
                  </>
                )}
              </div>
            ) : null}
          </div>
        ) : (
          <HeaderAction
            className="gallery-signin-btn ato-button ato-button--secondary"
            onClick={() => (onSignIn ? onSignIn() : onNavigate("/settings"))}
          ><Message message={"Sign in"} /></HeaderAction>
        )}
        <AiPromptFeedback
          feedback={aiPrompt.feedback}
          onDismiss={aiPrompt.dismiss}
        />
      </>}
    />
  );
}

/**
 * The core header: Library, the registered navigation entries, the registered
 * actions and account-menu rows. Used when no distribution replaces the header.
 */
export default function CoreHeader({
  onNavigate,
  user,
  onSignIn,
  onSignOut,
  activeSection,
}: ShellHeaderHostProps) {
  useLocale();
  const { header } = useExtensions();
  const slot = { onNavigate, user: user ?? null, activeSection: activeSection ?? null };
  const showLibrary = header.showLibrary ?? true;
  const hasNav = showLibrary || header.navItems.length > 0;
  return (
    <ShellHeader
      onNavigate={onNavigate}
      user={user}
      onSignIn={onSignIn}
      onSignOut={onSignOut}
      className="gallery-header gallery-header--discovery"
      nav={user && hasNav ? (
        <nav className="discovery-header-nav" aria-label={t("Primary")}>
          {showLibrary ? (
            <HeaderNavItem
              label={t("Library")}
              title={t("Library")}
              current={activeSection === "library"}
              onClick={() => onNavigate("/")}
              icon={<Library size={18} aria-hidden="true" />}
            >
              <span><Message message={"Library"} /></span>
            </HeaderNavItem>
          ) : null}
          {header.navItems.map((item) => (
            <HeaderNavItem
              key={item.id}
              label={t(item.label)}
              title={t(item.label)}
              current={activeSection === item.id}
              onClick={() => onNavigate(item.route)}
              icon={item.icon}
            >
              <span>{t(item.label)}</span>
            </HeaderNavItem>
          ))}
        </nav>
      ) : undefined}
      actions={user ? header.actions.map((Action, index) => <Action key={index} {...slot} />) : null}
      accountMenuItems={(close) => header.accountMenuItems.map((Item, index) => (
        <Item key={index} onNavigate={onNavigate} close={close} />
      ))}
      showRunners={header.showRunners ?? true}
    />
  );
}
