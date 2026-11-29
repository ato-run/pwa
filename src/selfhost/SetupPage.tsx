// The page an administrator's one-time setup link opens. The code arrives in
// the fragment so it never reaches the host's access log; it is moved into
// memory and the fragment is rewritten away before any request runs. The
// account then gets a password of its own: the setup code is one-time, so
// without one the person could not sign in again.
import { useEffect, useRef, useState, type FormEvent } from "react";
import { t, useLocale } from "@/i18n/locale";
import AuthFrame from "@/components/auth/AuthFrame";

/** The API's rule for the password this page sets. */
export const PASSWORD_MIN = 12;
export const PASSWORD_MAX = 128;

const SETUP_PATH = "/v1/selfhost/auth/setup";
const PASSWORD_PATH = "/v1/selfhost/me/password";
const ME_PATH = "/v1/selfhost/me";

type SetupAccount = {
  email: string;
  name: string | null;
  title: string | null;
};

type AccountFields = { email: string | null; name: string | null; title: string | null };

const NO_ACCOUNT: AccountFields = { email: null, name: null, title: null };

/** The code `#code=...` carries, or null when the fragment has none. */
export function setupCodeFromFragment(hash: string): string | null {
  const code = new URLSearchParams(hash.replace(/^#/, "")).get("code");
  const trimmed = code?.trim() ?? "";
  return trimmed || null;
}

/** Why the API would refuse this password; empty when it is acceptable. */
export function passwordProblem(password: string, confirmation: string): string {
  if (password.length < PASSWORD_MIN || password.length > PASSWORD_MAX) {
    return t("Use 12 to 128 characters.");
  }
  return password === confirmation ? "" : t("The passwords do not match.");
}

function accountFields(value: unknown): AccountFields {
  const record = typeof value === "object" && value !== null ? value as Record<string, unknown> : {};
  const text = (key: string) => {
    const field = record[key];
    return typeof field === "string" && field.trim() ? field : null;
  };
  return { email: text("email"), name: text("name"), title: text("title") };
}

async function readJson(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

/** Who the setup code just signed in: the setup answer, then `/me` for the
 *  name and title the setup answer does not carry. */
async function setupAccount(response: Response): Promise<SetupAccount> {
  const body: unknown = await readJson(response);
  const fromSetup = accountFields((body as { account?: unknown } | null)?.account);
  let fromMe: AccountFields = NO_ACCOUNT;
  try {
    const me = await fetch(ME_PATH, { credentials: "same-origin" });
    if (me.ok) {
      fromMe = accountFields(((await readJson(me)) as { account?: unknown } | null)?.account);
    }
  } catch {
    // The address from the setup answer is enough for this page.
  }
  return {
    email: fromMe.email ?? fromSetup.email ?? "",
    name: fromMe.name ?? fromSetup.name,
    title: fromMe.title ?? fromSetup.title,
  };
}

/**
 * A one-time setup code hands this browser an account. Its fragment form is
 * the only place the code may live, and the password step is required: there
 * is no other way in until the account has one.
 */
export default function SetupPage() {
  useLocale();
  const [phase, setPhase] = useState<"code" | "checking" | "password">("code");
  const [code, setCode] = useState("");
  const [account, setAccount] = useState<SetupAccount | null>(null);
  const [error, setError] = useState("");
  const [retryCode, setRetryCode] = useState<string | null>(null);
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [setting, setSetting] = useState(false);
  const captured = useRef(false);
  const exchanging = useRef(false);

  async function exchange(value: string) {
    if (exchanging.current) return;
    exchanging.current = true;
    setPhase("checking");
    setError("");
    setRetryCode(null);
    try {
      const response = await fetch(SETUP_PATH, {
        method: "POST",
        credentials: "same-origin",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ code: value, session_label: "Browser" }),
      });
      if (response.ok) {
        const signedInAccount = await setupAccount(response);
        setAccount(signedInAccount);
        setCode("");
        setPhase("password");
        return;
      }
      if (response.status === 400) {
        setError(t("This setup code is invalid or has expired. Ask your administrator for a new one."));
      } else if (response.status === 429) {
        setError(t("Too many requests. Try again shortly."));
        setRetryCode(value);
      } else {
        setError(t("Could not complete setup. Try again."));
        setRetryCode(value);
      }
      setPhase("code");
    } catch {
      setError(t("Could not complete setup. Try again."));
      setRetryCode(value);
      setPhase("code");
    } finally {
      exchanging.current = false;
    }
  }

  // The fragment is the only place the code may live: take it out of the
  // address bar (and with it history, logs and the referrer) before a request.
  useEffect(() => {
    if (captured.current) return;
    captured.current = true;
    const fromFragment = setupCodeFromFragment(window.location.hash);
    window.history.replaceState(null, "", window.location.pathname + window.location.search);
    if (!fromFragment) return;
    setCode(fromFragment);
    void exchange(fromFragment);
    // The exchange reads only state setters and the page's own fetch.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function submitCode(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const value = code.trim();
    if (!value) return;
    void exchange(value);
  }

  async function submitPassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (setting) return;
    const problem = passwordProblem(password, confirmation);
    if (problem) {
      setError(problem);
      return;
    }
    setSetting(true);
    setError("");
    try {
      const response = await fetch(PASSWORD_PATH, {
        method: "POST",
        credentials: "same-origin",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ new_password: password }),
      });
      if (response.ok) {
        // The session cookie is set; a page load picks it up and opens the Library.
        window.location.assign("/");
        return;
      }
      setError(response.status === 429
        ? t("Too many requests. Try again shortly.")
        : t("Could not set your password. Try again."));
    } catch {
      setError(t("Could not set your password. Try again."));
    }
    setSetting(false);
  }

  return <AuthFrame
    wordmark="Ato"
    languageSelect={false}
    heading={phase === "password" ? t("Set a password") : t("Set up your account")}
  >
    {phase === "password" && account
      ? <form className="auth-otp" onSubmit={submitPassword}>
        {account.name || account.title
          ? <p className="auth-otp-framing">{[account.name, account.title].filter(Boolean).join(" · ")}</p>
          : null}
        {account.email ? <p className="auth-otp-framing">{account.email}</p> : null}
        <label className="auth-otp-label" htmlFor="selfhost-setup-password">{t("New password")}</label>
        <input
          id="selfhost-setup-password"
          className="auth-otp-input"
          name="new_password"
          type="password"
          autoComplete="new-password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          disabled={setting}
          required
        />
        <label className="auth-otp-label" htmlFor="selfhost-setup-confirm">{t("Confirm new password")}</label>
        <input
          id="selfhost-setup-confirm"
          className="auth-otp-input"
          name="confirm_password"
          type="password"
          autoComplete="new-password"
          value={confirmation}
          onChange={(event) => setConfirmation(event.target.value)}
          disabled={setting}
          required
        />
        <p className="auth-otp-hint">{t("Use 12 to 128 characters.")}</p>
        {error ? <p className="auth-error" role="alert">{error}</p> : null}
        <button type="submit" className="auth-social-btn auth-social-btn--email" disabled={setting}>
          {setting ? t("Setting the password…") : t("Set password")}
        </button>
      </form>
      : <form className="auth-otp" onSubmit={submitCode}>
        {error ? <p className="auth-error" role="alert">{error}</p> : null}
        <p className="auth-otp-framing">{t("Enter the setup code your administrator gave you.")}</p>
        <label className="auth-otp-label" htmlFor="selfhost-setup-code">{t("Setup code")}</label>
        <input
          id="selfhost-setup-code"
          className="auth-otp-input"
          name="code"
          type="text"
          value={code}
          onChange={(event) => setCode(event.target.value)}
          autoComplete="off"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          disabled={phase === "checking"}
          required
        />
        <button
          type="submit"
          className="auth-social-btn auth-social-btn--email"
          disabled={phase === "checking" || !code.trim()}
        >{phase === "checking" ? t("Checking the code…") : t("Continue")}</button>
        {retryCode !== null && phase === "code"
          ? <button type="button" className="auth-social-btn" onClick={() => void exchange(retryCode)}>{t("Try again")}</button>
          : null}
      </form>}
  </AuthFrame>;
}
