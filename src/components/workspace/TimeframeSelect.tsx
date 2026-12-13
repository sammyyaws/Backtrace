"use client";

import { TIMEFRAME_GROUPS, isTimeframe } from "@/lib/market/timeframes";
import { isTimeframeSupported } from "@/lib/market/service";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { setTimeframe } from "@/store/slices/chartSlice";

/** Timeframe selector (SRS §3.3). Options come from TIMEFRAME_GROUPS. */
export default function TimeframeSelect() {
  const dispatch = useAppDispatch();
  const { instrumentId, timeframe } = useAppSelector((s) => s.chart);

  return (
    <select
      aria-label="Timeframe"
      value={timeframe}
      onChange={(e) => isTimeframe(e.target.value) && dispatch(setTimeframe(e.target.value))}
      className="h-8 rounded bg-transparent px-1 max-md:h-9 max-md:w-16 max-md:px-0.5 text-sm font-medium text-fg hover:bg-hover [&>optgroup]:bg-raised"
    >
      {TIMEFRAME_GROUPS.map((g) => (
        <optgroup key={g.label} label={g.label}>
          {g.items.map((tf) => (
            <option key={tf} value={tf} disabled={!isTimeframeSupported(instrumentId, tf)}>
              {tf}
            </option>
          ))}
        </optgroup>
      ))}
    </select>
  );
}
