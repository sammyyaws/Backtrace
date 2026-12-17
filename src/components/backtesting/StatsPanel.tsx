"use client";

import { useEffect, useState } from "react";
import { getBalanceCurve, getStatistics, type CurvePoint, type Statistics } from "@/lib/api/backtesting";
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
  const [data, setData] = useState<{ stats: Statistics; curve: CurvePoint[] } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!sessionId) return;
    let live = true;
    Promise.all([getStatistics(sessionId), getBalanceCurve(sessionId)])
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
      <BalanceCurve points={data.curve} />
    </div>
  );
}

/** Balance after each fill, with the drawdown below the running peak shaded. */
function BalanceCurve({ points }: { points: CurvePoint[] }) {
  if (points.length < 2) return <p className="w-full text-muted md:w-72">The balance curve appears after the first closed trade.</p>;
  const W = 288;
  const H = 120;
  const values = points.map((p) => p.balance);
  const peaks = values.map((_, i) => Math.max(...values.slice(0, i + 1)));
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  const span = hi - lo || 1;
  const x = (i: number) => (i / (points.length - 1)) * W;
  const y = (v: number) => H - 4 - ((v - lo) / span) * (H - 8);
  const line = values.map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join("");
  const dd = `${peaks.map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join("")}${values
    .map((v, i) => `L${x(values.length - 1 - i).toFixed(1)},${y(values[values.length - 1 - i]).toFixed(1)}`)
    .join("")}Z`;
  const up = values[values.length - 1] >= values[0];
  return (
    <figure className="w-full shrink-0 md:w-72">
      <svg viewBox={`0 0 ${W} ${H}`} className="h-28 w-full" role="img" aria-label="Balance curve">
        <path d={dd} className="fill-down/15" />
        <path d={line} fill="none" strokeWidth={1.5} className={up ? "stroke-up" : "stroke-down"} />
      </svg>
      <figcaption className="flex justify-between text-[11px] text-muted">
        <span>Balance after each fill</span>
        <span className="tabular-nums">
          {money(lo)} – {money(hi)}
        </span>
      </figcaption>
    </figure>
  );
}
