"use client";

import clsx from "clsx";
import { money } from "@/components/backtesting/format";
import type { CalendarDay } from "@/lib/api/journal";

/** Cumulative P/L line with drawdown shaded below the running peak. */
export function EquityChart({ points, height = 160 }: { points: { cumulative: number; drawdown: number }[]; height?: number }) {
  if (points.length < 2) return <p className="py-8 text-center text-xs text-muted">The curve appears after two closed trades.</p>;
  const W = 600;
  const H = height;
  const values = [0, ...points.map((p) => p.cumulative)];
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  const span = hi - lo || 1;
  const x = (i: number) => (i / points.length) * W;
  const y = (v: number) => H - 6 - ((v - lo) / span) * (H - 12);
  const line = `M0,${y(0).toFixed(1)}` + points.map((p, i) => `L${x(i + 1).toFixed(1)},${y(p.cumulative).toFixed(1)}`).join("");
  const peak = points.map((p) => p.cumulative - p.drawdown);
  const dd = `M0,${y(0).toFixed(1)}` + peak.map((v, i) => `L${x(i + 1).toFixed(1)},${y(v).toFixed(1)}`).join("") +
    [...points].reverse().map((p, i) => `L${x(points.length - i).toFixed(1)},${y(p.cumulative).toFixed(1)}`).join("") + "Z";  // prettier-ignore
  const up = points[points.length - 1].cumulative >= 0;
  return (
    <figure>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full" style={{ height: H }} preserveAspectRatio="none" role="img" aria-label="Cumulative P/L">
        <line x1={0} x2={W} y1={y(0)} y2={y(0)} className="stroke-line" strokeDasharray="4 3" vectorEffect="non-scaling-stroke" />
        <path d={dd} className="fill-down/15" />
        <path d={line} fill="none" strokeWidth={2} className={up ? "stroke-up" : "stroke-down"} vectorEffect="non-scaling-stroke" />
      </svg>
      <figcaption className="flex justify-between text-[11px] text-muted">
        <span>Cumulative net P/L by trade · drawdown shaded</span>
        <span className="tabular-nums">{money(lo)} – {money(hi)}</span>
      </figcaption>
    </figure>
  );
}

/** Bars above / below zero with labels under them. */
export function Bars({ data, height = 120, format = (v: number) => money(v, true) }: {
  /** `tone` overrides the colour (counts of losing trades are positive numbers but read as losses). */
  data: { label: string; value: number; tone?: "up" | "down" }[]; height?: number; format?: (v: number) => string;
}) {
  if (!data.some((d) => d.value !== 0)) return <p className="py-6 text-center text-xs text-muted">Nothing to show yet.</p>;
  const max = Math.max(1e-9, ...data.map((d) => Math.abs(d.value)));
  const anyNeg = data.some((d) => d.value < 0);
  const anyPos = data.some((d) => d.value > 0);
  return (
    <div className="flex items-stretch gap-1 overflow-x-auto" style={{ height }}>
      {data.map((d) => {
        const pct = (Math.abs(d.value) / max) * (anyNeg && anyPos ? 50 : 100);
        return (
          <div key={d.label} title={`${d.label}: ${format(d.value)}`} className="flex min-w-6 flex-1 flex-col items-center text-[10px] text-muted">
            <div className="relative w-full flex-1">
              <div
                className={clsx("absolute inset-x-0.5 rounded-sm", (d.tone ?? (d.value >= 0 ? "up" : "down")) === "up" ? "bg-up" : "bg-down")}
                style={anyNeg && anyPos
                  ? d.value >= 0 ? { bottom: "50%", height: `${pct}%` } : { top: "50%", height: `${pct}%` }
                  : d.value >= 0 ? { bottom: 0, height: `${pct}%` } : { top: 0, height: `${pct}%` }}  // prettier-ignore
              />
            </div>
            <span className="truncate">{d.label}</span>
          </div>
        );
      })}
    </div>
  );
}

/**
 * A month of trading: each day shows its net P/L and trades. Days without trades are blank; a day that
 * traded to exactly zero shows $0.00 (journal spec 2.3).
 */
export function MonthCalendar({ month, days, onPick, picked }: { month: string; days: CalendarDay[]; onPick: (d: string) => void; picked: string | null }) {
  const [y, m] = month.split("-").map(Number);
  const first = new Date(Date.UTC(y, m - 1, 1));
  const count = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const lead = (first.getUTCDay() + 6) % 7; // Monday first
  const byDate = Object.fromEntries(days.map((d) => [d.date, d]));
  const cells: (string | null)[] = [...Array(lead).fill(null), ...Array.from({ length: count }, (_, i) => `${month}-${String(i + 1).padStart(2, "0")}`)];
  return (
    <div className="grid grid-cols-7 gap-1 text-[11px]">
      {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => (
        <div key={d} className="text-center text-muted">{d}</div>
      ))}
      {cells.map((date, i) => {
        if (!date) return <div key={`e${i}`} />;
        const d = byDate[date];
        return (
          <button
            key={date}
            type="button"
            onClick={() => onPick(date)}
            className={clsx(
              "flex min-h-14 flex-col rounded border p-1 text-left",
              picked === date ? "border-accent" : "border-line",
              d ? (d.netProfit > 0 ? "bg-up/10" : d.netProfit < 0 ? "bg-down/10" : "bg-sunken") : "hover:bg-hover",
            )}
          >
            <span className="text-muted">{Number(date.slice(8))}</span>
            {d && (
              <>
                <span className={clsx("font-medium tabular-nums", d.netProfit > 0 ? "text-up" : d.netProfit < 0 ? "text-down" : "text-fg")}>
                  {money(d.netProfit, true)}
                </span>
                <span className="text-muted">{d.trades} · {d.winRate.toFixed(0)}%</span>
              </>
            )}
          </button>
        );
      })}
    </div>
  );
}
