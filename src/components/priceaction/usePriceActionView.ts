"use client";

import { useSyncExternalStore } from "react";
import { priceActionView, type PriceActionView } from "@/components/chart/priceaction/PriceActionAdapter";

/** Live price action results (summary, recent events, selected object) from the chart adapter. */
export const usePriceActionView = (): PriceActionView => useSyncExternalStore(priceActionView.subscribe, priceActionView.getSnapshot, priceActionView.getSnapshot);
