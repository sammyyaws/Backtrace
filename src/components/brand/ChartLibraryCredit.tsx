import clsx from "clsx";
import { CHART_LIBRARY_CREDIT } from "@/config/attribution";

/** The required credit line for TradingView Lightweight Charts™ (see config/attribution.ts). */
export default function ChartLibraryCredit({ className }: { className?: string }) {
  return (
    <a href={CHART_LIBRARY_CREDIT.href} target="_blank" rel="noopener noreferrer" className={clsx("underline-offset-4 hover:underline", className)}>
      {CHART_LIBRARY_CREDIT.text}
    </a>
  );
}
