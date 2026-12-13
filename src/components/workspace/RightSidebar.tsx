"use client";

import clsx from "clsx";
import { MdChevronLeft, MdChevronRight } from "react-icons/md";
import { INSTRUMENTS } from "@/lib/market/instruments";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { setInstrument } from "@/store/slices/chartSlice";
import { toggleRightSidebar } from "@/store/slices/uiSlice";
import ToolButton from "./ToolButton";

/**
 * Collapsible right sidebar with a watchlist (SRS §3.1.4, §3.5).
 * Phase 1 starter: one default list; multiple lists, prices and persistence come next.
 */
export default function RightSidebar() {
  const dispatch = useAppDispatch();
  const open = useAppSelector((s) => s.ui.rightSidebarOpen);
  const instrumentId = useAppSelector((s) => s.chart.instrumentId);

  return (
    <aside
      className={clsx(
        "flex shrink-0 flex-col border-l border-slate-200 bg-white dark:border-slate-800 dark:bg-[#131722]",
        open ? "w-72" : "w-11",
      )}
    >
      <div className="flex h-10 items-center justify-between border-b border-slate-200 px-1.5 dark:border-slate-800">
        {open && <span className="pl-1 text-xs font-semibold uppercase tracking-wide text-slate-500">Watchlist</span>}
        <ToolButton label={open ? "Collapse sidebar" : "Expand sidebar"} onClick={() => dispatch(toggleRightSidebar())}>
          {open ? <MdChevronRight size={18} /> : <MdChevronLeft size={18} />}
        </ToolButton>
      </div>

      {open && (
        <ul className="flex-1 overflow-y-auto text-sm">
          <li className="grid grid-cols-[1fr_auto] px-3 py-1 text-[11px] uppercase text-slate-500">
            <span>Symbol</span>
            <span>Status</span>
          </li>
          {INSTRUMENTS.map((i) => (
            <li key={i.id}>
              <button
                type="button"
                disabled={i.status !== "active"}
                onClick={() => dispatch(setInstrument(i.id))}
                className={clsx(
                  "grid w-full grid-cols-[1fr_auto] items-center px-3 py-1.5 text-left hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-40 dark:hover:bg-slate-800",
                  i.id === instrumentId && "bg-slate-100 dark:bg-slate-800",
                )}
              >
                <span>
                  <span className="block font-medium text-slate-800 dark:text-slate-100">{i.symbol}</span>
                  <span className="block truncate text-xs text-slate-500">{i.name}</span>
                </span>
                <span className="text-xs text-slate-500">{i.status === "active" ? i.exchange : "no data"}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </aside>
  );
}
