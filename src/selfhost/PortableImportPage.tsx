import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { RunnersApiClient, type RunnerDevice } from "@/api/runnersClient";
import {
  importPortableApplication,
  addStoppedPortableApplication,
  type PortableBindingResolver,
  type PortableDerivationResolver,
  type PortablePlacementResolver,
} from "@/api/portableApplicationClient";
import BindingRequirementsForm from "@/components/personal-apps/BindingRequirementsForm";
import { refreshMyApps } from "@/components/personal-apps/myAppsStore";
import { Upload } from "lucide-react";
import { internalLinkProps } from "@/app/routing/internalLink";
import { t, useLocale } from "@/i18n/locale";

const runnerClient = new RunnersApiClient();

// Both prompts can be interrupted by navigation or by the user stopping the
// wait. The import client owns the idempotent request once a launch is sent.
function promptFor<T>(signal: AbortSignal, render: (answer: (value: T) => void) => void): Promise<T> {
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const abort = () => reject(signal.reason);
    signal.addEventListener("abort", abort, { once: true });
    render(value => {
      signal.removeEventListener("abort", abort);
      resolve(value);
    });
  });
}

export default function PortableImportPage({ onNavigate = (route: string) => window.location.assign(route) }: {
  session?: unknown;
  onNavigate?: (route: string) => void;
}) {
  useLocale();
  const fileInput = useRef<HTMLInputElement>(null);
  const [runners, setRunners] = useState<RunnerDevice[] | null>(null);
  const [runnerId, setRunnerId] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [prompt, setPrompt] = useState<ReactNode>(null);
  const attempt = useRef<AbortController | null>(null);
  useEffect(() => {
    let mounted = true;
    runnerClient.listRunners().then(list => {
      if (mounted) setRunners(list.filter(device => device.status === "active" && device.management_kind !== "ato_managed"));
    }).catch(cause => { if (mounted) setError(String(cause)); });
    return () => { mounted = false; attempt.current?.abort(); };
  }, []);

  const bindings: PortableBindingResolver = (requirements, signal) =>
    promptFor(signal, answer => setPrompt(<BindingRequirementsForm requirements={requirements}
      onSubmit={values => { setPrompt(null); answer(values); }} onCancel={() => attempt.current?.abort()} />));

  const derivation: PortableDerivationResolver = (candidates, signal) =>
    promptFor(signal, answer => setPrompt(<fieldset className="add-app-portable-route">
      <legend>{t("Choose the exact route to run.")}</legend>
      {candidates.map(candidate => <button type="button" className="wizard-btn wizard-btn--ghost" key={candidate.derivation_ref}
        onClick={() => { setPrompt(null); answer(candidate.derivation_ref); }}>
        {candidate.realization} <code>{candidate.derivation_ref}</code>
      </button>)}
    </fieldset>));

  async function start(event: FormEvent) {
    event.preventDefault();
    if (!file || attempt.current) return;
    const stopped = ((event.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null)?.value === "stopped";
    /**
     * Where the selected route runs, decided only after the host validated
     * the bundle. A Static Web route is served by this host itself, so it
     * needs no Runner (and must import even when none is connected); every
     * other route runs on the Runner the person chose.
     */
    const chosenRunner = runners?.find(device => device.id === runnerId) ?? null;
    const placement: PortablePlacementResolver = route => {
      if (route.realization === "static_web") return { kind: "managed" };
      if (!chosenRunner) throw new Error(t("Choose a Runner for this app."));
      if (!stopped && !chosenRunner.online) throw new Error(t("That Runner is offline."));
      return { kind: "user_runner", runner_id: chosenRunner.id };
    };
    const active = new AbortController();
    attempt.current = active;
    setError("");
    setStatus(t("Starting"));
    try {
      const progress = (_phase: string, message: string) => {
        if (!active.signal.aborted) setStatus(t(message));
      };
      if (stopped) await addStoppedPortableApplication(file, progress, active.signal, bindings, placement, derivation);
      else await importPortableApplication(file, progress, active.signal, "all_declared", bindings, placement, derivation);
      // The Library paints from a coalescing launcher store, so the refresh it
      // asks for on mount can be skipped as "just refreshed". Force the read
      // past that window before the SPA navigation replaces this screen: the
      // imported App must be on the Library without a manual reload.
      void refreshMyApps({ force: true });
      if (!active.signal.aborted) onNavigate("/");
    } catch (cause) {
      if (!active.signal.aborted) setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      attempt.current = null;
      setStatus("");
      setPrompt(null);
    }
  }

  return (
    <div className="add-app">
      <header className="add-app-head">
        <h1 className="add-app-title">{t("Add App")}</h1>
      </header>
      {error && <div className="wizard-alert wizard-alert--danger" role="alert">{error}</div>}
      <form onSubmit={start}>
        <div className="add-app-drop">
          <span className="add-app-drop-glyph" aria-hidden><Upload size={26} /></span>
          <p className="add-app-drop-title">{file ? file.name : t("Choose a file")}</p>
          <p className="add-app-drop-kinds">.capsule</p>
          <div className="add-app-drop-actions">
            <button type="button" className="wizard-btn wizard-btn--primary" disabled={Boolean(status)}
              onClick={() => fileInput.current?.click()}>{t("Choose a file")}</button>
          </div>
        </div>
        <input ref={fileInput} type="file" accept=".capsule,application/vnd.ato.capsule" hidden
          aria-label={t("Choose a file")}
          disabled={Boolean(status)} onChange={event => setFile(event.currentTarget.files?.[0] ?? null)} />
        <fieldset className="add-app-portable-route">
          <legend>{t("Run on")}</legend>
          {runners === null ? <p role="status">{t("Loading…")}</p> : null}
          {runners?.map(device => (
            <label key={device.id}>
              <input type="radio" name="portable-runner" value={device.id} checked={runnerId === device.id}
                disabled={Boolean(status)} onChange={() => setRunnerId(device.id)} />
              {device.display_name}{device.online ? "" : ` · ${t("Offline")}`}
            </label>
          ))}
          {runners && !runners.some(device => device.online)
            ? <a {...internalLinkProps("/runners", onNavigate)}>{t("Connect a new runner")}</a> : null}
        </fieldset>
        <div className="add-app-drop-actions">
          {/* Enabled once a file is chosen: only the host can say whether the
              bundle's selected route is a Static Web route that needs no
              Runner, so refusing before validation would shut those out. */}
          <button type="submit" value="run" className="wizard-btn wizard-btn--primary"
            disabled={!file || Boolean(status)}>{t("Run")}</button>
          <button type="submit" value="stopped" className="wizard-btn wizard-btn--ghost"
            disabled={!file || Boolean(status)}>{t("Add to Library")}</button>
        </div>
      </form>
      {status && (
        <div className="add-app-progress" role="status" aria-live="polite">
          <p className="add-app-progress-line">{status}</p>
          <button type="button" className="wizard-btn wizard-btn--ghost" onClick={() => attempt.current?.abort()}>{t("Stop waiting")}</button>
        </div>
      )}
      {prompt}
    </div>
  );
}
