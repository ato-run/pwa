import { useRef } from "react";

import { RunnersApiClient } from "@/api/runnersClient";

/**
 * The cookie-session Runner client, shared by the execution-environment
 * screens.
 *
 * The screens take the client as a prop so a test can drive them without the
 * network; the fallback is created once per mounted screen, so an effect that
 * depends on the client does not re-run on every render.
 */
export function useRunnerClient(injected?: RunnersApiClient): RunnersApiClient {
  const fallback = useRef<RunnersApiClient | null>(null);
  if (!fallback.current) fallback.current = new RunnersApiClient();
  return injected ?? fallback.current;
}
