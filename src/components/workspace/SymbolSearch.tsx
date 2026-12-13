"use client";

import { useEffect, useRef, useState } from "react";
import { MdSearch } from "react-icons/md";
import { getInstrument, searchInstruments } from "@/lib/market/instruments";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { setInstrument } from "@/store/slices/chartSlice";

/** Symbol search (SRS §3.4). Uses the local seed list until /api/instruments/search exists. */
export default function SymbolSearch() {
  const dispatch = useAppDispatch();
  const instrumentId = useAppSelector((s) => s.chart.instrumentId);
  const current = getInstrument(instrumentId);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const boxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (!boxRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);

  const results = searchInstruments(query);

  return (
    <div ref={boxRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="flex h-8 items-center gap-1.5 rounded px-2 text-sm font-semibold text-slate-800 hover:bg-slate-200 dark:text-slate-100 dark:hover:bg-slate-800"
        title="Symbol search"
      >
        <MdSearch size={18} />
        {current?.symbol ?? "Symbol"}
      </button>

      {open && (
        <div className="absolute left-0 top-9 z-30 w-80 rounded-md border border-slate-200 bg-white shadow-xl dark:border-slate-700 dark:bg-slate-900">
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => e.key === "Escape" && setOpen(false)}
            placeholder="Search symbol or name"
            className="w-full border-b border-slate-200 bg-transparent px-3 py-2 text-sm outline-none dark:border-slate-700 dark:text-slate-100"
          />
          <ul className="max-h-80 overflow-y-auto py-1">
            {results.map((i) => (
              <li key={i.id}>
                <button
                  type="button"
                  disabled={i.status !== "active"}
                  onClick={() => {
                    dispatch(setInstrument(i.id));
                    setOpen(false);
                    setQuery("");
                  }}
                  className="flex w-full items-center justify-between px-3 py-1.5 text-left text-sm hover:bg-slate-100 disabled:opacity-40 dark:hover:bg-slate-800"
                >
                  <span className="min-w-0 truncate">
                    <span className="font-medium text-slate-800 dark:text-slate-100">{i.symbol}</span>
                    <span className="ml-2 text-slate-500">{i.name}</span>
                  </span>
                  <span className="ml-2 shrink-0 text-xs text-slate-500">
                    {i.status === "active" ? `${i.assetClass} · ${i.exchange}` : "no data yet"}
                  </span>
                </button>
              </li>
            ))}
            {results.length === 0 && <li className="px-3 py-2 text-sm text-slate-500">No matches</li>}
          </ul>
        </div>
      )}
    </div>
  );
}
