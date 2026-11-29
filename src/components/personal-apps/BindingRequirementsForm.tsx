import { useState } from "react";

import type { PortableBindingRequirement } from "@/api/portableApplicationClient";
import { t } from "@/i18n/locale";
import { Message } from "@/i18n/Message";

/** The verified requirement plus a server-supplied presentation label. */
export interface LabeledBindingRequirement extends PortableBindingRequirement {
  label?: string;
}

/**
 * Secret entry for Bindings a verified definition declares.
 *
 * The same form serves the `.capsule` import and Discover launches: a value
 * lives only in this component's state until it is handed to the caller, which
 * sends it once to the API. It is never stored, logged, or put in a URL.
 */
export default function BindingRequirementsForm({
  requirements,
  onSubmit,
  onCancel,
  submitLabel = "Connect",
}: {
  requirements: LabeledBindingRequirement[];
  onSubmit: (values: Record<string, string>) => void;
  onCancel: () => void;
  submitLabel?: string;
}) {
  const [values, setValues] = useState<Record<string, string>>({});
  const complete = requirements.every(
    (binding) => (values[binding.id] ?? "").length > 0,
  );
  return (
    <form
      className="add-app-connect add-app-connect--open"
      onSubmit={(event) => {
        event.preventDefault();
        if (!complete) return;
        const submitted = { ...values };
        // Drop the local copy as soon as the caller owns the values.
        setValues({});
        onSubmit(submitted);
      }}
    >
      <h2 className="add-app-connect-title">
        <Message message={"Missing connections"} />
      </h2>
      {requirements.map((binding) => (
        <label className="add-app-connect-label" key={binding.id}>
          {binding.label ?? binding.id}
          <input
            className="add-app-input"
            type="password"
            autoComplete="off"
            spellCheck={false}
            value={values[binding.id] ?? ""}
            onChange={(event) =>
              setValues((current) => ({
                ...current,
                [binding.id]: event.target.value,
              }))
            }
          />
        </label>
      ))}
      <div className="add-app-connect-row">
        <button
          type="submit"
          className="wizard-btn wizard-btn--primary"
          disabled={!complete}
        >
          {t(submitLabel)}
        </button>
        <button
          type="button"
          className="wizard-btn wizard-btn--ghost"
          onClick={onCancel}
        >
          <Message message={"Cancel"} />
        </button>
      </div>
    </form>
  );
}
