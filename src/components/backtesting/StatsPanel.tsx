"use client";

import { useEffect, useState } from "react";
import { getEquityCurve, getStatistics, type EquityPoint, type Statistics } from "@/lib/api/backtesting";
import { saveBlob } from "@/lib/api/client";
import { exportReport } from "@/lib/api/journal";
import { errorMessage } from "@/lib/backtesting/useTrading";
import { useAppSelector } from "@/store/hooks";
import { duration, money, pnlClass } from "./format";

function ratio(n: number | null, digits = 2) {
  return n === null ? "–" : n.toFixed(digits);
}

/** Session statistics and the balance curve, from the backend's recorded fills. */
export default function StatsPanel() {
  const sessionId = useAppSelector((s) => s.replay.session?.id ?? null);
  const revision = useAppSelector((s) => s.backtest.revision);
  const [data, setData] = useState<{ stats: Statistics; curve: EquityPoint[] } | null>(null);
  const [exporting, setExporting] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!sessionId) return;
    let live = true;
    Promise.all([getStatistics(sessionId), getEquityCurve(sessionId)])
      .then(([stats, curve]) => {
        if (!live) return;
        setData({ stats, curve });
        setError(null);
      })
      .catch((e) => live && setError(errorMessage(e)));
    return () => {
      live = false;
    };
  }, [sessionId, revision]);

  if (error) return <p className="p-3 text-xs text-danger">{error}</p>;
  if (!data) return <p className="p-3 text-xs text-muted">Loading…</p>;
  const s = data.stats;
  const rows: [string, string, string?][] = [
    ["Net profit", money(s.netProfit, true), pnlClass(s.netProfit)],
    ["Return", s.returnPercent === null ? "–" : `${s.returnPercent.toFixed(2)}%`, pnlClass(s.returnPercent)],
    ["Trades", `${s.totalTrades}${s.openTrades ? ` (+${s.openTrades} open)` : ""}`],
    ["Win rate", s.winRate === null ? "–" : `${s.winRate.toFixed(1)}%`],
    ["Wins / losses / even", `${s.winningTrades} / ${s.losingTrades} / ${s.breakevenTrades}`],
    ["Profit factor", ratio(s.profitFactor)],
    ["Expectancy / trade", money(s.expectancy, true)],
    ["Average R", s.averageRMultiple === null ? "–" : `${s.averageRMultiple.toFixed(2)}R`],
    ["Planned reward : risk", s.averagePlannedRiskReward === null ? "–" : `${s.averagePlannedRiskReward.toFixed(2)} : 1`],
    ["Average win", money(s.averageWin)],
    ["Average loss", money(s.averageLoss)],
    ["Largest win", money(s.largestWin)],
    ["Largest loss", money(s.largestLoss)],
    ["Max drawdown", `${money(s.maxDrawdown)} (${s.maxDrawdownPercent.toFixed(2)}%)`],
    ["Wins / losses in a row", `${s.maxConsecutiveWins} / ${s.maxConsecutiveLosses}`],
    ["Average hold", duration(s.averageHoldingSeconds)],
    ["Commission", money(s.totalCommission)],
    ["Spread + slippage", money(s.totalSpreadCost + s.totalSlippageCost)],
  ];

  const download = async (type: "csv" | "xlsx" | "pdf") => {
    if (!sessionId) return;
    setExporting(type);
    try {
      saveBlob(await exportReport(type, { backtestSession: sessionId }, "Backtest results"), `backtest-${sessionId}.${type}`);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setExporting(null);
    }
  };

  return (
    <div className="flex flex-col gap-3 p-3 text-xs md:flex-row">
      <dl className="grid flex-1 grid-cols-[max-content_1fr] content-start gap-x-4 gap-y-1 lg:grid-cols-[max-content_1fr_max-content_1fr]">
        {rows.map(([label, value, cls]) => (
          <div key={label} className="contents">
            <dt className="whitespace-nowrap text-muted">{label}</dt>
            <dd className={`tabular-nums ${cls ?? "text-fg"}`}>{value}</dd>
          </div>
        ))}
      </dl>
      <div className="flex flex-col gap-2">
        <EquityCurve points={data.curve} />
        <div className="flex items-center gap-1.5">
          <span className="text-muted">Export</span>
          {(["csv", "xlsx", "pdf"] as const).map((t) => (
            <button key={t} type="button" disabled={exporting !== null} onClick={() => void download(t)}
                    className="rounded border border-line px-2 py-0.5 text-[11px] uppercase text-fg hover:bg-hover disabled:opacity-50">
              {exporting === t ? "…" : t === "xlsx" ? "Excel" : t}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

/** Equity (open trades valued) and balance through the session, with equity drawdown shaded. */
function EquityCurve({ points }: { points: EquityPoint[] }) {
  if (points.length < 2) return <p className="w-full text-muted md:w-72">The equity curve appears once the session has moved on.</p>;
  const W = 288;
  const H = 120;
  const all = points.flatMap((p) => [p.equity, p.balance]);
  const lo = Math.min(...all);
  const hi = Math.max(...all);
  const span = hi - lo || 1;
  const t0 = points[0].time;
  const t1 = points[points.length - 1].time || t0 + 1;
  const x = (t: number) => ((t - t0) / (t1 - t0 || 1)) * W;
  const y = (v: number) => H - 4 - ((v - lo) / span) * (H - 8);
  const path = (key: "equity" | "balance") => points.map((p, i) => `${i ? "L" : "M"}${x(p.time).toFixed(1)},${y(p[key]).toFixed(1)}`).join("");
  const peaks: number[] = [];
  points.forEach((p, i) => peaks.push(Math.max(p.equity, i ? peaks[i - 1] : p.equity)));
  const dd = `${points.map((p, i) => `${i ? "L" : "M"}${x(p.time).toFixed(1)},${y(peaks[i]).toFixed(1)}`).join("")}${[...points]
    .reverse()
    .map((p) => `L${x(p.time).toFixed(1)},${y(p.equity).toFixed(1)}`)
    .join("")}Z`;
  const last = points[points.length - 1];
  return (
    <figure className="w-full shrink-0 md:w-72">
      <svg viewBox={`0 0 ${W} ${H}`} className="h-28 w-full" role="img" aria-label="Equity and balance curve">
        <path d={dd} className="fill-down/15" />
        <path d={path("balance")} fill="none" strokeWidth={1} strokeDasharray="3 2" className="stroke-muted" />
        <path d={path("equity")} fill="none" strokeWidth={1.5} className={last.equity >= points[0].equity ? "stroke-up" : "stroke-down"} />
      </svg>
      <figcaption className="flex justify-between text-[11px] text-muted">
        <span>Equity (line) · balance (dashed)</span>
        <span className="tabular-nums">
          {money(lo)} – {money(hi)}
        </span>
      </figcaption>
    </figure>
  );
}
