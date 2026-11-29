/**
 * Home Widgets — client-side shapes.
 *
 * A Widget is a standalone child Surface OF an Application: it shares the
 * Application's `app_id`, version and icons, and looks at the SAME Instance
 * (same data, same state) as the full App. Pinning one creates no Instance,
 * starts no Run, and grants no new authority.
 *
 * `WidgetDefinition` is owned by the Application (its presentation metadata).
 * `HomeWidget` is owned by the user (their Home arrangement): a placement
 * bound to `(instance_id, widget_id)` plus the resolved definition.
 */

export type WidgetSize = "small" | "medium";

export type WidgetSourceKind = "app" | "system";

export interface WidgetDefinition {
  id: string;
  name: string;
  description: string | null;
  /** Surface-root-relative path, e.g. `/widgets/pending`. Never absolute. */
  path: string;
  sizes: WidgetSize[];
  defaultSize: WidgetSize;
}

export interface HomeWidgetInstance {
  instance_id: string;
  compute_id: string;
  schema_id: string;
  display_name: string;
  app_url: string;
  role: string;
  status: string;
  runtime_state: string;
  execution_class: string | null;
  execution_provider: "managed_cloud" | "personal_runner" | null;
}

export interface HomeWidget {
  placement_id: string;
  instance_id: string;
  widget_id: string;
  size: WidgetSize;
  position: number;
  created_at: string;
  updated_at: string;
  source_kind: WidgetSourceKind;
  /** Null when the current App version no longer declares this widget. */
  definition: WidgetDefinition | null;
  unavailable_reason: "widget_removed" | null;
  /** `instance.app_url + definition.path`, validated. Null when unavailable. */
  url: string | null;
  instance: HomeWidgetInstance | null;
}

/** Order placements the way the server does: position first, id breaks ties. */
export function sortHomeWidgets(widgets: HomeWidget[]): HomeWidget[] {
  return [...widgets].sort((a, b) =>
    a.position === b.position
      ? (a.placement_id < b.placement_id ? -1 : 1)
      : a.position - b.position,
  );
}
