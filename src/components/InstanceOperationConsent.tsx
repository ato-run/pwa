import { Message } from "@/i18n/Message";
import { useEffect } from "react";

/** Old connector-specific links now lead to the same account-wide editor. */
export default function InstanceOperationConsent({
  navigate,
}: {
  navigate: (path: string) => void;
}) {
  const params = new URLSearchParams(window.location.search);
  const requestId = params.get("request_id");
  const instanceId = params.get("instance_id");
  useEffect(() => {
    navigate(
      requestId
        ? `/instance-consent?request_id=${encodeURIComponent(requestId)}`
        : instanceId
          ? `/settings/permissions/${encodeURIComponent(instanceId)}`
          : "/settings/permissions",
    );
  }, [requestId, instanceId, navigate]);
  return <p role="status"><Message message={"Opening shared MCP settings…"} /></p>;
}
