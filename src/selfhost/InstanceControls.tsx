import { useEffect, useRef, useState } from "react";
import { computeClient, listPersonalApps } from "@/components/personal-apps/computeClient";
import { readPreparedImport, startStoredPortableApplication } from "@/api/portableApplicationClient";
import RuntimeNetworkControls from "@/components/personal-apps/RuntimeNetworkControls";
import VolumeDataControls from "@/components/personal-apps/VolumeDataControls";
import type { PersonalApp, VolumeSummary } from "@/components/personal-apps/types";
import { Message } from "@/i18n/Message";
import { t, useLocale } from "@/i18n/locale";
import InstanceRemoval from "./InstanceRemoval";

export type OwnedInstance = { app: PersonalApp; volume: VolumeSummary | null };

/**
 * One owned instance as the API serves it without a per-instance read: its
 * Library row, its Runner volume and its staged import. `revision` re-reads.
 */
export function useOwnedInstance(instanceId: string, revision: number) {
  const [loaded, setLoaded] = useState<OwnedInstance | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    setError("");
    Promise.all([listPersonalApps(controller.signal), computeClient.readData(instanceId, controller.signal), readPreparedImport(instanceId, controller.signal)])
      .then(([{ instances }, { volume }, prepared]) => {
        if (controller.signal.aborted) return;
        const app = instances.find(item => item.instance_id === instanceId && item.role === "owner");
        if (!app) throw new Error(t("This app isn't available."));
        setLoaded({ app: { ...app, prepared_import: prepared }, volume });
      }).catch(cause => {
        if (!controller.signal.aborted) {
          setLoaded(null);
          setError(cause instanceof Error ? cause.message : String(cause));
        }
      });
    return () => controller.abort();
  }, [instanceId, revision]);
  return { loaded, error };
}

/**
 * What an owner can do to one instance: run a staged import, keep it running
 * or stop it, checkpoint and restore its data, delete that data, remove it.
 * Drawn as the cards of the app details sheet.
 */
export default function InstanceControls({ loaded, onChanged, onRemoved }: {
  loaded: OwnedInstance;
  onChanged: () => void;
  onRemoved: () => void;
}) {
  useLocale();
  const [error, setError] = useState("");
  const [startStatus, setStartStatus] = useState("");
  const launch = useRef<AbortController | null>(null);
  useEffect(() => () => launch.current?.abort(), []);
  const instanceId = loaded.app.instance_id;
  const prepared = loaded.app.prepared_import;
  async function start() {
    if (!prepared || launch.current) return;
    const active = new AbortController();
    launch.current = active;
    setError("");
    setStartStatus(t("Starting"));
    try {
      await startStoredPortableApplication(prepared, (_phase, message) => setStartStatus(t(message)), active.signal);
      if (!active.signal.aborted) onChanged();
    } catch (cause) {
      if (!active.signal.aborted) setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setStartStatus("");
      launch.current = null;
    }
  }
  const refresh = async () => { onChanged(); };
  const staged = prepared?.placement.kind === "user_runner" && !prepared.run_id && !prepared.lease_id && prepared.verification_status === "pending";
  return (
    <div className="detail-app">
      <section className="detail-card" aria-labelledby="instance-settings-run">
        <h2 id="instance-settings-run"><Message message={"Runtime"} /></h2>
        {staged ? (
          <div className="app-panel-confirm-actions">
            <button type="button" className="wizard-btn wizard-btn--primary" disabled={Boolean(startStatus)} onClick={() => void start()}>{t("Run")}</button>
          </div>
        ) : null}
        {startStatus ? <p className="app-panel-note" role="status">{startStatus}</p> : null}
        {error ? <div className="wizard-alert wizard-alert--danger" role="alert">{error}</div> : null}
        <RuntimeNetworkControls app={loaded.app} onChanged={refresh} />
      </section>
      {loaded.volume ? (
        <section className="detail-card" aria-labelledby="instance-settings-data">
          <h2 id="instance-settings-data"><Message message={"Data"} /></h2>
          <VolumeDataControls instanceId={instanceId} volume={loaded.volume} onChanged={refresh} />
        </section>
      ) : null}
      <section className="detail-card">
        <InstanceRemoval instanceId={instanceId} volume={loaded.volume} onChanged={onChanged} onRemoved={onRemoved} />
      </section>
    </div>
  );
}
