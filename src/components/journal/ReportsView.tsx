"use client";

import { useState } from "react";
import { saveBlob } from "@/lib/api/client";
import { exportReport, importBacktesting, type TradeFilters } from "@/lib/api/journal";
import { errorMessage } from "@/lib/backtesting/useTrading";
import Mt5Import from "./Mt5Import";
import { button, Field, input, primary, Section } from "./ui";

const DAY = 86_400;
const PERIODS: { id: string; label: string; range: () => TradeFilters }[] = [
  { id: "filters", label: "Current filters", range: () => ({}) },
  { id: "day", label: "Today", range: () => { const d = new Date(); return { from: Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) / 1000 }; } },
  { id: "week", label: "Last 7 days", range: () => ({ from: Math.floor(Date.now() / 1000) - 7 * DAY }) },
  { id: "month", label: "This month", range: () => { const d = new Date(); return { from: Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1) / 1000 }; } },
  { id: "year", label: "This year", range: () => ({ from: Date.UTC(new Date().getUTCFullYear(), 0, 1) / 1000 }) },
];  // prettier-ignore

/** Reports and exports (spec 14): CSV, Excel or PDF of the filtered trades with summary and definitions. */
export default function ReportsView({ filters }: { filters: TradeFilters }) {
  const [period, setPeriod] = useState("filters");
  const [title, setTitle] = useState("Trading journal report");
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);

  const download = async (type: "csv" | "xlsx" | "pdf") => {
    setBusy(type);
    setNote(null);
    try {
      const range = PERIODS.find((p) => p.id === period)!.range();
      const blob = await exportReport(type, { ...filters, ...range }, title);
      saveBlob(blob, `${title.replace(/[^A-Za-z0-9 _-]/g, "").trim() || "journal"}.${type}`);
    } catch (e) {
      setNote(errorMessage(e));
    } finally {
      setBusy(null);
    }
  };
  const reimport = async () => {
    setBusy("import");
    try {
      const r = await importBacktesting();
      setNote(`${r.trades} backtest trades checked; the journal is up to date.`);
    } catch (e) {
      setNote(errorMessage(e));
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="flex flex-col gap-3">
      <Section title="Export a report">
        <div className="grid gap-2 md:grid-cols-3">
          <Field label="Title"><input value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)} className={input} /></Field>
          <Field label="Period">
            <select value={period} onChange={(e) => setPeriod(e.target.value)} className={input}>
              {PERIODS.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
            </select>
          </Field>
        </div>
        <p className="text-[11px] text-muted">
          Uses the filters above (strategy, source, session, …). Excel has the trades, the summary with definitions, breakdowns by instrument, strategy,
          setup, session, day and month, and the equity curve. PDF has the summary, curve, breakdowns and trades.
        </p>
        <div className="flex gap-2">
          <button type="button" disabled={busy !== null} onClick={() => void download("pdf")} className={primary}>{busy === "pdf" ? "Making…" : "PDF report"}</button>
          <button type="button" disabled={busy !== null} onClick={() => void download("xlsx")} className={button}>{busy === "xlsx" ? "Making…" : "Excel"}</button>
          <button type="button" disabled={busy !== null} onClick={() => void download("csv")} className={button}>{busy === "csv" ? "Making…" : "CSV"}</button>
        </div>
      </Section>
      <Section title="Import from MetaTrader 5">
        <Mt5Import />
      </Section>
      <Section title="Backtest trades">
        <p className="text-xs text-muted">
          Backtest trades come in by themselves. This checks every backtesting session again (nothing is duplicated).
        </p>
        <div><button type="button" disabled={busy !== null} onClick={() => void reimport()} className={button}>{busy === "import" ? "Checking…" : "Check backtest trades"}</button></div>
      </Section>
      {note && <p className="text-xs text-muted">{note}</p>}
    </div>
  );
}
