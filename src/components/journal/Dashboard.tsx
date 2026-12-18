"use client";

import clsx from "clsx";
import { useEffect, useMemo, useState } from "react";
import {
  getBreakdown,
  getCalendar,
  getEquity,
  getOverview,
  listTrades,
  type Breakdown,
  type BreakdownRow,
  type CalendarDay,
  type EquityPoint,
  type JournalTrade,
  type Overview,
  type TradeFilters,
} from "@/lib/api/journal";
import { errorMessage } from "@/lib/backtesting/useTrading";
import { duration, money, pnlClass } from "@/components/backtesting/format";
import { Bars, EquityChart, MonthCalendar } from "./charts";
import TradeTable from "./TradeTable";
import { Section, sessionLabel } from "./ui";

const BREAKDOWNS: { id: Breakdown; label: string }[] = [
  { id: "instrument", label: "Instrument" },
  { id: "strategy", label: "Strategy" },
  { id: "setup", label: "Setup" },
  { id: "session", label: "Session" },
  { id: "weekday", label: "Day" },
  { id: "timeframe", label: "Timeframe" },
  { id: "source", label: "Source" },
];

function currentMonth() {
  return new Date().toISOString().slice(0, 7);
}

function shiftMonth(month: string, n: number) {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7);
}

export function Metric({ label, value, className }: { label: string; value: string; className?: string }) {
  return (
    <div className="rounded-md border border-line p-2">
      <div className="text-[11px] text-muted">{label}</div>
      <div className={clsx("text-base font-semibold tabular-nums", className ?? "text-fg")}>{value}</div>
    </div>
  );
}

const fx = (n: number | null, d = 2) => (n === null ? "–" : n.toFixed(d));

/** Journal dashboard (spec 2): figures, curves, calendar and breakdowns, for the current filters. */
export default function Dashboard({ filters }: { filters: TradeFilters }) {
  const [data, setData] = useState<{ o: Overview; eq: EquityPoint[]; month: BreakdownRow[]; trades: JournalTrade[] } | null>(null);
  const [by, setBy] = useState<Breakdown>("instrument");
  const [rows, setRows] = useState<BreakdownRow[]>([]);
  const [month, setMonth] = useState(currentMonth);
  const [days, setDays] = useState<CalendarDay[]>([]);
  const [day, setDay] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    Promise.all([getOverview(filters), getEquity(filters), getBreakdown(filters, "month"), listTrades({ ...filters, status: "closed" }, { pageSize: 500 })])
      .then(([o, eq, m, t]) => {
        if (!live) return;
        setData({ o, eq, month: m, trades: t.results });
        // Open the calendar on the month of the latest trade.
        const last = eq.at(-1)?.time;
        if (last) setMonth(new Date(last * 1000).toISOString().slice(0, 7));
      })
      .catch((e) => live && setError(errorMessage(e)));
    return () => {
      live = false;
    };
  }, [filters]);
  useEffect(() => {
    let live = true;
    getBreakdown(filters, by).then((r) => live && setRows(r)).catch(() => undefined);
    return () => {
      live = false;
    };
  }, [filters, by]);
  useEffect(() => {
    let live = true;
    getCalendar(filters, month).then((d) => live && setDays(d)).catch(() => undefined);
    return () => {
      live = false;
    };
  }, [filters, month]);

  // R-multiple and result distributions (spec 2.2), from the closed trades.
  const distributions = useMemo(() => {
    const trades = data?.trades ?? [];
    const buckets = ["≤-2", "-2..-1", "-1..0", "0..1", "1..2", "2..3", "≥3"];
    const r = buckets.map((label, i) => ({ label, value: 0, tone: (i < 3 ? "down" : "up") as "up" | "down" }));
    for (const t of trades) {
      if (t.rMultiple === null) continue;
      const v = t.rMultiple;
      const i = v <= -2 ? 0 : v <= -1 ? 1 : v < 0 ? 2 : v < 1 ? 3 : v < 2 ? 4 : v < 3 ? 5 : 6;
      r[i].value += 1;
    }
    const daily = [...days].map((d) => ({ label: d.date.slice(8), value: d.netProfit }));
    return { r, daily };
  }, [data, days]);

  if (error) return <p className="text-sm text-danger">{error}</p>;
  if (!data) return <p className="text-sm text-muted">Loading…</p>;
  const o = data.o;
  const dayFilters: TradeFilters | null = day
    ? { ...filters, from: Date.parse(`${day}T00:00:00Z`) / 1000, to: Date.parse(`${day}T23:59:59Z`) / 1000 }
    : null;

  return (
    <div className="flex flex-col gap-3">
      {o.totalTrades === 0 && (
        <p className="rounded border border-line p-3 text-sm text-muted">
          No closed trades here yet. Trades from your backtesting sessions appear by themselves; you can also add trades by hand on the Trades tab.
        </p>
      )}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-6">
        <Metric label="Net P/L" value={money(o.netProfit, true)} className={pnlClass(o.netProfit)} />
        <Metric label="Trades" value={`${o.totalTrades}${o.openTrades ? ` (+${o.openTrades} open)` : ""}`} />
        <Metric label="Win rate" value={o.winRate === null ? "–" : `${o.winRate.toFixed(1)}%`} />
        <Metric label="Profit factor" value={fx(o.profitFactor)} />
        <Metric label="Average R" value={o.averageRMultiple === null ? "–" : `${o.averageRMultiple.toFixed(2)}R`} className={pnlClass(o.averageRMultiple)} />
        <Metric label="Max drawdown" value={money(o.maxDrawdown)} />
        <Metric label="Wins / losses" value={`${o.winningTrades} / ${o.losingTrades}`} />
        <Metric label="Average win" value={money(o.averageWin)} />
        <Metric label="Average loss" value={money(o.averageLoss)} />
        <Metric label="Largest win / loss" value={`${money(o.largestWin)} / ${money(o.largestLoss)}`} />
        <Metric label="Average hold" value={duration(o.averageHoldingSeconds)} />
        <Metric label="Costs" value={money(o.totalCosts)} />
        <Metric label="Planned reward : risk" value={o.averagePlannedRiskReward === null ? "–" : `${o.averagePlannedRiskReward.toFixed(2)} : 1`} />
        <Metric label="Expectancy" value={money(o.expectancy, true)} className={pnlClass(o.expectancy)} />
        <Metric label="Gross profit / loss" value={`${money(o.grossProfit)} / ${money(o.grossLoss)}`} />
        <Metric label="Streaks (win / loss)" value={`${o.maxConsecutiveWins} / ${o.maxConsecutiveLosses}`} />
        <Metric label="Execution rating" value={o.averageExecutionRating === null ? "–" : `${o.averageExecutionRating.toFixed(1)} / 5`} />
      </div>
      {o.otherCurrencyTrades > 0 && (
        <p className="text-[11px] text-muted">{o.otherCurrencyTrades} trades with P/L in another currency are left out of these figures (amounts in different currencies aren&apos;t added up).</p>
      )}

      <div className="grid gap-3 lg:grid-cols-2">
        <Section title="Equity">
          <EquityChart points={data.eq} />
        </Section>
        <Section title="Monthly P/L">
          <Bars data={data.month.map((m) => ({ label: m.key.slice(2), value: m.netProfit }))} height={170} />
        </Section>
      </div>

      <div className="grid gap-3 lg:grid-cols-2">
        <Section title="Calendar" actions={
          <span className="flex items-center gap-1 text-xs">
            <button type="button" aria-label="Previous month" onClick={() => setMonth(shiftMonth(month, -1))} className="rounded px-1.5 hover:bg-hover">‹</button>
            <span className="tabular-nums">{month}</span>
            <button type="button" aria-label="Next month" onClick={() => setMonth(shiftMonth(month, 1))} className="rounded px-1.5 hover:bg-hover">›</button>
          </span>
        }>
          <MonthCalendar month={month} days={days} picked={day} onPick={(d) => setDay(day === d ? null : d)} />
          <Bars data={distributions.daily} height={60} />
        </Section>
        <Section title="R-multiple distribution">
          <Bars data={distributions.r} height={170} format={(v) => `${v} trades`} />
        </Section>
      </div>

      {dayFilters && (
        <Section title={`Trades on ${day}`} actions={<button type="button" onClick={() => setDay(null)} className="text-xs text-accent">Close</button>}>
          <TradeTable filters={dayFilters} compact />
        </Section>
      )}

      <Section title="Performance by" actions={
        <select aria-label="Group by" value={by} onChange={(e) => setBy(e.target.value as Breakdown)} className="h-7 rounded border border-line bg-surface px-1 text-xs">
          {BREAKDOWNS.map((b) => <option key={b.id} value={b.id}>{b.label}</option>)}
        </select>
      }>
        <BreakdownTable rows={rows} by={by} />
      </Section>
    </div>
  );
}

export function BreakdownTable({ rows, by }: { rows: BreakdownRow[]; by: Breakdown }) {
  if (!rows.length) return <p className="text-xs text-muted">No closed trades.</p>;
  const label = (k: string) => (by === "session" ? sessionLabel(k) : k);
  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse text-xs tabular-nums">
        <thead>
          <tr className="border-b border-line text-left text-muted">
            {["", "Trades", "Win rate", "Net P/L", "Profit factor", "Average R", "Max drawdown", "Rating"].map((h) => (
              <th key={h} className="px-2 py-1 font-normal">{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.key} className="border-b border-line/60">
              <td className="px-2 py-1 font-medium text-fg">{label(r.key)}</td>
              <td className="px-2 py-1">{r.totalTrades}</td>
              <td className="px-2 py-1">{r.winRate === null ? "–" : `${r.winRate.toFixed(1)}%`}</td>
              <td className={clsx("px-2 py-1", pnlClass(r.netProfit))}>{money(r.netProfit, true)}</td>
              <td className="px-2 py-1">{fx(r.profitFactor)}</td>
              <td className="px-2 py-1">{r.averageRMultiple === null ? "–" : `${r.averageRMultiple.toFixed(2)}R`}</td>
              <td className="px-2 py-1">{money(r.maxDrawdown)}</td>
              <td className="px-2 py-1">{fx(r.averageExecutionRating, 1)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
