"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { getOverview, listTrades, type JournalTrade, type Overview } from "@/lib/api/journal";
import { money, pnlClass, utc } from "@/components/backtesting/format";
import { useAppSelector } from "@/store/hooks";

/** Bottom-panel tab: the last 30 days at a glance and the latest trades, with a way into the journal. */
export default function JournalPanel() {
  const status = useAppSelector((s) => s.account.status);
  const revision = useAppSelector((s) => s.backtest.revision);
  const [data, setData] = useState<{ o: Overview; trades: JournalTrade[] } | null>(null);
  useEffect(() => {
    if (status !== "signedIn") return;
    let live = true;
    const from = Math.floor(Date.now() / 1000) - 30 * 86_400;
    Promise.all([getOverview({ from }), listTrades({}, { pageSize: 8 })])
      .then(([o, t]) => live && setData({ o, trades: t.results }))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [status, revision]);

  if (status !== "signedIn") {
    return (
      <div className="flex h-full items-center justify-center gap-2 p-4 text-sm text-muted">
        The trading journal needs an account. <Link href="/login" className="text-accent">Sign in</Link>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-2 p-3 text-xs">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
        <span className="text-muted">Last 30 days</span>
        {data && (
          <>
            <span>Net <span className={pnlClass(data.o.netProfit)}>{money(data.o.netProfit, true)}</span></span>
            <span>Trades {data.o.totalTrades}</span>
            <span>Win rate {data.o.winRate === null ? "–" : `${data.o.winRate.toFixed(0)}%`}</span>
            <span>Avg R {data.o.averageRMultiple === null ? "–" : data.o.averageRMultiple.toFixed(2)}</span>
          </>
        )}
        <Link href="/journal" className="ml-auto rounded bg-accent px-2.5 py-1 font-medium text-on-accent">Open journal</Link>
      </div>
      <ul className="flex flex-col divide-y divide-line tabular-nums">
        {data?.trades.map((t) => (
          <li key={t.id} className="flex gap-3 py-1">
            <span className="w-32 text-muted">{utc(t.entryTime)}</span>
            <span className="w-20 font-medium text-fg">{t.symbol}</span>
            <span className="w-12">{t.direction}</span>
            <span className="w-16 text-muted">{t.source}</span>
            <span className={pnlClass(t.netPnl)}>{t.netPnl === null ? t.status : money(t.netPnl, true)}</span>
          </li>
        ))}
        {data && data.trades.length === 0 && <li className="py-2 text-muted">No trades yet. Backtest trades appear here by themselves.</li>}
      </ul>
    </div>
  );
}
