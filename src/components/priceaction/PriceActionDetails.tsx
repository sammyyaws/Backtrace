"use client";

import { MdClose } from "react-icons/md";
import { STATUS_LABEL, colorOf } from "@/lib/priceaction";
import { selectPriceAction } from "@/components/chart/priceaction/PriceActionAdapter";
import { usePriceActionView } from "./usePriceActionView";

/**
 * Details of a clicked detection (Price Action SRS §18.5 "inspect detection information"):
 * what it is, its status and every status change, when it was created and confirmed, prices,
 * the candles involved, the timeframe and the detector's metadata.
 * A card in the chart's top-right corner on desktop, a bottom sheet on phones.
 */

const utc = (t: number) => `${new Date(t * 1000).toISOString().slice(0, 16).replace("T", " ")} UTC`;
const fmt = (v: unknown) => (typeof v === "number" ? (Number.isInteger(v) && v > 1e9 ? utc(v) : String(Math.round(v * 1e6) / 1e6)) : Array.isArray(v) ? v.join(", ") : String(v));

export default function PriceActionDetails() {
  const { selected: o } = usePriceActionView();
  if (!o) return null;
  const title = o.kind === "bos" ? "Break of structure" : o.kind === "choch" ? "Change of character" : o.kind === "sweep" ? "Liquidity sweep" : o.type;
  return (
    <section
      aria-label="Price action details"
      className="absolute z-30 flex max-h-[70%] w-72 flex-col overflow-hidden rounded-md border border-line bg-raised text-xs shadow-xl md:right-16 md:top-2 max-md:inset-x-2 max-md:bottom-2 max-md:w-auto"
    >
      <header className="flex items-center gap-2 border-b border-line px-3 py-2">
        <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: colorOf(o) }} aria-hidden />
        <span className="min-w-0 flex-1 truncate text-sm font-semibold text-fg">{title}</span>
        <button type="button" aria-label="Close details" onClick={() => selectPriceAction(null)} className="flex h-7 w-7 items-center justify-center rounded text-muted hover:bg-hover hover:text-fg">
          <MdClose size={16} />
        </button>
      </header>
      <div className="min-h-0 overflow-y-auto px-3 py-2">
        {o.developing && <p className="mb-2 rounded bg-panel px-2 py-1 text-amber-400">Developing: based on the candle that is still forming. It may change or disappear when it closes.</p>}
        <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
          <Item k="Type">{o.kind} · {o.type}</Item>
          <Item k="Direction">{o.direction}</Item>
          <Item k="Status">{STATUS_LABEL[o.status] ?? o.status}</Item>
          <Item k="Timeframe">{o.symbol.split(":").pop()} · {o.timeframe}</Item>
          <Item k="Created">{utc(o.createdTime)}</Item>
          <Item k="Confirmed">{utc(o.confirmedTime)}</Item>
          <Item k="Price">{fmt(o.price)}</Item>
          {o.upper !== undefined && <Item k="Zone">{fmt(o.lower)} – {fmt(o.upper)}</Item>}
          <Item k="Candles">{o.sources.length} ({o.sources.map((s) => utc(s.time).slice(5, 16)).join(", ")})</Item>
        </dl>
        {o.history.length > 1 && (
          <>
            <h4 className="mb-1 mt-3 text-[11px] font-semibold uppercase tracking-wide text-muted">Status history</h4>
            <ol className="space-y-0.5">
              {o.history.map((h, i) => (
                <li key={i} className="flex justify-between gap-2"><span className="text-fg">{STATUS_LABEL[h.status] ?? h.status}</span><span className="text-muted">{utc(h.time)}</span></li>
              ))}
            </ol>
          </>
        )}
        {Object.keys(o.meta).length > 0 && (
          <>
            <h4 className="mb-1 mt-3 text-[11px] font-semibold uppercase tracking-wide text-muted">Detection details</h4>
            <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
              {Object.entries(o.meta).map(([k, v]) => <Item key={k} k={k}>{fmt(v)}</Item>)}
            </dl>
          </>
        )}
        <p className="mt-3 break-all text-[10px] text-muted">id: <code className="select-all">{o.id}</code></p>
      </div>
    </section>
  );
}

function Item({ k, children }: { k: string; children: React.ReactNode }) {
  return (
    <>
      <dt className="text-muted">{k}</dt>
      <dd className="min-w-0 break-words text-fg">{children}</dd>
    </>
  );
}
