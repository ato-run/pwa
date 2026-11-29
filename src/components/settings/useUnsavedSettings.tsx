import { t } from "@/i18n/locale";
import { Message } from "@/i18n/Message";
import { useEffect, useRef, useState } from "react";
import { registerNavigationBlocker } from "../../app/routing/navigationGuard";
import { ConfirmDialog } from "./SettingsUI";
export function useUnsavedSettings(dirty: boolean, busy = false) {
  const [pending, setPending] = useState<(() => void) | null>(null);
  const state = useRef({ dirty, busy });
  state.current = { dirty, busy };
  useEffect(() => {
    if (!dirty && !busy) return;
    const unregister = registerNavigationBlocker((proceed) => {
      if (state.current.busy) return;
      if (!state.current.dirty) proceed();
      else setPending(() => proceed);
    });
    const unload = (event: BeforeUnloadEvent) => {
      if (!state.current.dirty && !state.current.busy) return;
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", unload);
    return () => {
      unregister();
      window.removeEventListener("beforeunload", unload);
    };
  }, [dirty, busy]);
  return {
    dismiss: () => {
      state.current = { dirty: false, busy: false };
    },
    dialog: pending ? (
      <ConfirmDialog
        title={t("Discard changes?")}
        confirmLabel="Discard"
        onCancel={() => setPending(null)}
        onConfirm={() => {
          state.current.dirty = false;
          setPending(null);
          pending();
        }}
      >
        <p><Message message={"Your changes haven’t been saved."} /></p>
      </ConfirmDialog>
    ) : null,
  };
}
