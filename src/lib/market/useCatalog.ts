"use client";

import { useSyncExternalStore } from "react";
import { catalogVersion, subscribeCatalog } from "./instruments";

/** Re-render when the instrument catalog changes (the backend's list arriving, a daily refresh). */
export function useCatalogVersion(): number {
  return useSyncExternalStore(subscribeCatalog, catalogVersion, catalogVersion);
}
