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
    const close = (e: PointerEvent) => {
      if (!boxRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", close);
    return () => document.removeEventListener("pointerdown", close);
  }, [open]);

  const results = searchInstruments(query);

  return (
    <div ref={boxRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="flex h-8 items-center gap-1.5 rounded px-2 max-md:h-9 max-md:gap-1 max-md:px-1 text-sm font-semibold text-fg hover:bg-hover"
        title="Symbol search"
      >
        <MdSearch size={18} />
        {current?.symbol ?? "Symbol"}
      </button>

      {open && (
        <div className="absolute left-0 top-9 z-30 w-80 max-md:fixed max-md:inset-x-2 max-md:top-12 max-md:w-auto rounded-md border border-line bg-raised shadow-xl">
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => e.key === "Escape" && setOpen(false)}
            placeholder="Search symbol or name"
            className="w-full border-b border-line bg-transparent px-3 py-2 text-sm max-md:text-base text-fg outline-none placeholder:text-muted"
          />
          <ul className="max-h-80 max-md:max-h-[60dvh] overflow-y-auto py-1">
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
                  className="flex w-full items-center justify-between px-3 py-1.5 max-md:py-2.5 text-left text-sm hover:bg-hover disabled:opacity-40"
                >
                  <span className="min-w-0 truncate">
                    <span className="font-medium text-fg">{i.symbol}</span>
                    <span className="ml-2 text-muted">{i.name}</span>
                  </span>
                  <span className="ml-2 shrink-0 text-xs text-muted">
                    {i.status === "active" ? `${i.assetClass} · ${i.exchange}` : "no data yet"}
                  </span>
                </button>
              </li>
            ))}
            {results.length === 0 && <li className="px-3 py-2 text-sm text-muted">No matches</li>}
          </ul>
        </div>
      )}
    </div>
  );
}
