// The core set: what every distribution has. Library, Runners and Settings
// are routes of the core itself (src/app/routes/AccountRoutes.tsx) and the
// header's Library entry and account control are the core header's own; this
// set carries only the defaults a distribution may add to or reword.
import { atoBranding } from "@/app/branding";
import type { AppExtensionSet } from "./types";

export const coreExtensions: AppExtensionSet = {
  branding: atoBranding,
  library: { addRoute: "/apps/import" },
  labels: { notFoundAction: "Library", siteName: "Ato" },
};
