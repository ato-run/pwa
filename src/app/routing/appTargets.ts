// What a URL can point at, and the URL-owned state derived from it. These are
// router types: the Library addresses its own instances with them, so they do
// not depend on the Discover catalogue.
export type DiscoverySelection =
  | { kind: "discover"; id: string }
  | { kind: "instance"; id: string }
  | { kind: "preset"; id: string }
  | { kind: "capsule"; id: string };

export interface DiscoveryUrlState {
  selection: DiscoverySelection | null;
  themeId: string | null;
  query: string;
  /** `sort` in the URL; absent means the default Recommended order. */
  sort?: DiscoverySort;
}

export type DiscoverySort = "recommended" | "new" | "rating" | "popular" | "for_you";

export type AppDetailsTab =
  | "overview"
  | "app"
  | "data"
  | "permissions"
  | "source"
  | "comments"
  | "reviews";
export interface AppDetailsState {
  target: DiscoverySelection;
  tab: AppDetailsTab;
}
