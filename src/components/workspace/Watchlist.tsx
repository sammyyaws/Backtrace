"use client";

import clsx from "clsx";
import { INSTRUMENTS } from "@/lib/market/instruments";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { setInstrument } from "@/store/slices/chartSlice";

/**
 * Watchlist (SRS §3.5). Phase 1 starter showing the seed instruments.
 * Next: a watchlists slice (create/rename/reorder), prices and persistence.
 */
export default function Watchlist() {
  const dispatch = useAppDispatch();
  const instrumentId = useAppSelector((s) => s.chart.instrumentId);

  return (
    <ul className="flex-1 overflow-y-auto text-sm">
      <li className="grid grid-cols-[1fr_auto] px-3 py-1 text-[11px] uppercase text-muted">
        <span>Symbol</span>
        <span>Source</span>
      </li>
      {INSTRUMENTS.map((i) => (
        <li key={i.id}>
          <button
            type="button"
            disabled={i.status !== "active"}
            onClick={() => dispatch(setInstrument(i.id))}
            className={clsx(
              "grid w-full grid-cols-[1fr_auto] items-center px-3 py-1.5 text-left hover:bg-hover disabled:cursor-not-allowed disabled:opacity-40",
              i.id === instrumentId && "bg-hover",
            )}
          >
            <span className="min-w-0">
              <span className="block font-medium text-fg">{i.symbol}</span>
              <span className="block truncate text-xs text-muted">{i.name}</span>
            </span>
            <span className="text-xs text-muted">{i.status === "active" ? i.exchange : "no data"}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}
