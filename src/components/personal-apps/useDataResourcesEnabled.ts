import { useEffect, useState } from "react";
import { dataResourcesClient } from "@/api/dataResourcesClient";

/** Capability comes from the authenticated API, never a build-time PWA flag. */
export function useDataResourcesEnabled(instanceId?: string) {
  const [availableFor, setAvailableFor] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    setAvailableFor(null);
    if (instanceId) {
      dataResourcesClient
        .requirements(instanceId)
        .then(() => {
          if (live) setAvailableFor(instanceId);
        })
        .catch(() => {
          /* Existing UI is the fallback until capability is confirmed. */
        });
    }
    return () => {
      live = false;
    };
  }, [instanceId]);
  return !!instanceId && availableFor === instanceId;
}
