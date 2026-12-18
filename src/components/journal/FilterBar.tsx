"use client";

import clsx from "clsx";
import { useState } from "react";
import type { TradeFilters } from "@/lib/api/journal";
import { SESSIONS } from "./ui";
import { useJournalLabels } from "./useJournalLabels";

const DAY = 86_400;
type Range = "all" | "30d" | "month" | "ytd" | "custom";

function rangeOf(r: Range, now: number): { from?: number; to?: number } {
  const d = new Date(now * 1000);
  if (r === "30d") return { from: now - 30 * DAY };
  if (r === "month") return { from: Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1) / 1000 };
  if (r === "ytd") return { from: Date.UTC(d.getUTCFullYear(), 0, 1) / 1000 };
  return {};
}

const toInput = (t?: number) => (t ? new Date(t * 1000).toISOString().slice(0, 10) : "");
const fromInput = (v: string, end = false) => (v ? Date.parse(`${v}T${end ? "23:59:59" : "00:00:00"}Z`) / 1000 : undefined);

/** Filters shared by the dashboard, trade list, psychology and reports (journal spec 2.1, 15). */
export default function FilterBar({ value, onChange }: { value: TradeFilters; onChange: (f: TradeFilters) => void }) {
  const labels = useJournalLabels();
  const [range, setRange] = useState<Range>(value.from || value.to ? "custom" : "all");
  const set = (patch: TradeFilters) => onChange({ ...value, ...patch });
  const sel = "h-7 rounded border border-line bg-surface px-1.5 text-xs text-fg";

  return (
    <div className="flex flex-wrap items-center gap-1.5 text-xs">
      <select aria-label="Period" value={range} className={sel} onChange={(e) => {
        const r = e.target.value as Range;
        setRange(r);
        if (r !== "custom") onChange({ ...value, from: undefined, to: undefined, ...rangeOf(r, Math.floor(Date.now() / 1000)) });
      }}>
        <option value="all">All time</option>
        <option value="30d">Last 30 days</option>
        <option value="month">This month</option>
        <option value="ytd">This year</option>
        <option value="custom">Dates…</option>
      </select>
      {range === "custom" && (
        <>
          <input aria-label="From" type="date" value={toInput(value.from)} onChange={(e) => set({ from: fromInput(e.target.value) })} className={sel} />
          <input aria-label="To" type="date" value={toInput(value.to)} onChange={(e) => set({ to: fromInput(e.target.value, true) })} className={sel} />
        </>
      )}
      <select aria-label="Source" value={value.source ?? ""} onChange={(e) => set({ source: e.target.value || undefined })} className={sel}>
        <option value="">All sources</option>
        <option value="backtest">Backtest</option>
        <option value="manual">Manual</option>
        <option value="live">Live</option>
        <option value="imported">Imported</option>
      </select>
      {labels.accounts.length > 1 && (
        <select aria-label="Account" value={value.account ?? ""} onChange={(e) => set({ account: e.target.value || undefined })} className={sel}>
          <option value="">All accounts</option>
          {labels.accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
        </select>
      )}
      <select aria-label="Strategy" value={value.strategy ?? ""} onChange={(e) => set({ strategy: e.target.value || undefined })} className={sel}>
        <option value="">All strategies</option>
        {labels.strategies.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
      </select>
      <select aria-label="Setup" value={value.setup ?? ""} onChange={(e) => set({ setup: e.target.value || undefined })} className={sel}>
        <option value="">All setups</option>
        {labels.setups.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
      </select>
      <select aria-label="Trading session" value={value.session ?? ""} onChange={(e) => set({ session: e.target.value || undefined })} className={sel}>
        <option value="">All sessions</option>
        {SESSIONS.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
      </select>
      <select aria-label="Direction" value={value.direction ?? ""} onChange={(e) => set({ direction: e.target.value || undefined })} className={sel}>
        <option value="">Long and short</option>
        <option value="long">Long</option>
        <option value="short">Short</option>
      </select>
      <input aria-label="Symbol" value={value.symbol ?? ""} placeholder="Symbol" onChange={(e) => set({ symbol: e.target.value.toUpperCase() || undefined })}
             className={clsx(sel, "w-24")} />
      {Object.values(value).some((v) => v !== undefined && v !== "") && (
        <button type="button" onClick={() => { setRange("all"); onChange({}); }} className="text-accent hover:underline">Clear</button>
      )}
    </div>
  );
}
