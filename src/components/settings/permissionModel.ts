import { t } from "@/i18n/locale";
import type {
  McpPermission,
  McpPermissionLevel,
} from "../../api/mcpPermissionsClient";
export const MCP_LEVELS: {
  value: McpPermissionLevel;
  label: string;
  title: string;
  description: string;
}[] = [
  {
    value: "no",
    label: "Not allowed",
    title: "Don’t allow",
    description: "Connected AI can’t access saved data or app operations.",
  },
  {
    value: "read",
    label: "Data access only",
    title: "Access saved data",
    description:
      "Read saved app data. Does not allow search, aggregation or change operations.",
  },
  {
    value: "write",
    label: "Data + changes",
    title: "Access data and change it",
    description:
      "Read saved data and use change operations, including create, update or delete when provided by this app. Search and aggregation aren’t included.",
  },
  {
    value: "full",
    label: "All operations",
    title: "Access data and all operations",
    description:
      "Read saved data and use change operations, plus search, aggregation and other read-only app operations.",
  },
];
type SupportedCapabilities = Pick<
  McpPermission,
  "assets_supported" | "saved_data_supported" | "operations_supported"
>;
export function permissionLevels(permission?: SupportedCapabilities) {
  if (
    permission?.assets_supported !== true ||
    permission.saved_data_supported ||
    permission.operations_supported
  )
    return MCP_LEVELS;
  return MCP_LEVELS.map((level) => {
    const title =
      level.value === "read"
        ? "Read files"
        : level.value === "write"
          ? "Read, upload and delete files"
          : level.value === "full"
            ? "All available access"
            : level.title;
    return { ...level, title, label: title, description: "" };
  });
}
export const mcpLevelLabel = (
  level: McpPermissionLevel,
  permission?: SupportedCapabilities,
) =>
  t(
    permissionLevels(permission).find((item) => item.value === level)?.label ??
      "Unknown permission",
  );
export function enabledCapabilities(
  permission: McpPermission,
  level: McpPermissionLevel,
) {
  return [
    ...(permission.assets_supported === true && level !== "no"
      ? [
          {
            id: "assets-read",
            title: t("Read files"),
            description: t("Read files saved to this app."),
          },
        ]
      : []),
    ...(permission.assets_supported === true &&
    ["write", "full"].includes(level)
      ? [
          {
            id: "assets-write",
            title: t("Upload and delete files"),
            description: t("Add or remove files saved to this app."),
          },
        ]
      : []),
    ...(permission.saved_data_supported && level !== "no"
      ? [
          {
            id: "saved-data",
            title: t("Read saved data"),
            description: t("Access the app’s saved contents."),
          },
        ]
      : []),
    ...(permission.operations_supported
      ? permission.operations
          .filter(
            (op) =>
              level === "full" ||
              (level === "write" && op.state_access === "read_write"),
          )
          .map((op) => ({ ...op, id: `operation:${op.id}` }))
      : []),
  ];
}
export function permissionDelta(
  permission: McpPermission,
  next: McpPermissionLevel,
) {
  const current = enabledCapabilities(permission, permission.access_level),
    after = enabledCapabilities(permission, next);
  return {
    added: after.filter((a) => !current.some((b) => a.id === b.id)),
    removed: current.filter((a) => !after.some((b) => a.id === b.id)),
  };
}
