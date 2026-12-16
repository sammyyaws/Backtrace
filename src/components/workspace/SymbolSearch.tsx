"use client";

import { useEffect, useRef, useState } from "react";
import { MdSearch } from "react-icons/md";
import { getInstrument } from "@/lib/market/instruments";
import { useCatalogVersion } from "@/lib/market/useCatalog";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { setInstrument } from "@/store/slices/chartSlice";
import SymbolPicker from "./SymbolPicker";

/** Chart symbol search (SRS §3.4): every provider's symbols, filtered as you type, with their source. */
export default function SymbolSearch() {
  const dispatch = useAppDispatch();
  const instrumentId = useAppSelector((s) => s.chart.instrumentId);
  useCatalogVersion();
  const current = getInstrument(instrumentId);
  const [open, setOpen] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => {
      if (!boxRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", close);
    return () => document.removeEventListener("pointerdown", close);
  }, [open]);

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
        <div className="absolute left-0 top-9 z-30 w-96 max-md:fixed max-md:inset-x-2 max-md:top-12 max-md:w-auto rounded-md border border-line bg-raised shadow-xl">
          <SymbolPicker
            onPick={(i) => {
              dispatch(setInstrument(i.id));
              setOpen(false);
            }}
            onClose={() => setOpen(false)}
          />
        </div>
      )}
    </div>
  );
}
