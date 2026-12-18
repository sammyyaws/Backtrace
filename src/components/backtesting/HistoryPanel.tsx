"use client";

import clsx from "clsx";
import { Fragment, useEffect, useMemo, useState } from "react";
import { MdExpandLess, MdExpandMore } from "react-icons/md";
import { listTrades, type Trade } from "@/lib/api/backtesting";
import { errorMessage } from "@/lib/backtesting/useTrading";
import { useAppSelector } from "@/store/hooks";
import { duration, money, pnlClass, price, symbolOf, utc } from "./format";
import TradeJournalDialog from "./TradeJournalDialog";
import { useJournalLink } from "./useJournalLink";

type Filter = "all" | "wins" | "losses";

const cell = "px-2 py-1 whitespace-nowrap";
const head = "px-2 py-1 text-left font-normal text-muted whitespace-nowrap";
const KIND: Record<string, string> = { entry: "Entry", exit: "Exit", stop_loss: "Stop-loss", take_profit: "Take-profit" };

/** Closed trades of the open session, newest first, each with its fills. */
export default function HistoryPanel() {
  const sessionId = useAppSelector((s) => s.replay.session?.id ?? null);
  const revision = useAppSelector((s) => s.backtest.revision);
  const [loaded, setLoaded] = useState<{ key: string; trades: Trade[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>("all");
  const [symbol, setSymbol] = useState("");
  const [open, setOpen] = useState<number | null>(null);
  const journal = useJournalLink();
  const [documenting, setDocumenting] = useState<number | null>(null);
  const key = `${sessionId}|${revision}`;

  useEffect(() => {
    if (!sessionId) return;
    let live = true;
    listTrades(sessionId)
      .then((trades) => {
        if (!live) return;
        setLoaded({ key, trades });
        setError(null);
      })
      .catch((e) => live && setError(errorMessage(e)));
    return () => {
      live = false;
    };
  }, [sessionId, key]);

  const closed = useMemo(() => (loaded?.trades ?? []).filter((t) => t.status === "closed"), [loaded]);
  const symbols = useMemo(() => [...new Set(closed.map((t) => t.instrumentId))], [closed]);
  const shown = closed.filter(
    (t) => (filter === "all" || (filter === "wins" ? t.netPnl > 0 : t.netPnl < 0)) && (!symbol || t.instrumentId === symbol),
  );

  return (
    <div className="flex flex-col gap-2 p-2 text-xs">
      <div className="flex flex-wrap items-center gap-2">
        {(["all", "wins", "losses"] as const).map((f) => (
          <button
            key={f}
            type="button"
            onClick={() => setFilter(f)}
            className={clsx("h-6 rounded-full border px-2.5 capitalize", filter === f ? "border-accent bg-accent text-on-accent" : "border-line text-muted hover:bg-hover")}
          >
            {f}
          </button>
        ))}
        {symbols.length > 1 && (
          <select aria-label="Symbol" value={symbol} onChange={(e) => setSymbol(e.target.value)} className="h-6 rounded border border-line bg-panel px-1 text-xs text-fg">
            <option value="">All symbols</option>
            {symbols.map((s) => (
              <option key={s} value={s}>
                {symbolOf(s)}
              </option>
            ))}
          </select>
        )}
        <span className="ml-auto text-muted">{shown.length} trades</span>
      </div>
      {error && <p className="text-danger">{error}</p>}
      <div className="overflow-x-auto">
        <table className="w-full border-collapse tabular-nums">
          <thead>
            <tr className="border-b border-line">
              <th className={head} />
              <th className={head}>#</th>
              <th className={head}>Symbol</th>
              <th className={head}>Side</th>
              <th className={head}>Lots</th>
              <th className={head}>Entry</th>
              <th className={head}>Exit</th>
              <th className={head}>Opened (UTC)</th>
              <th className={head}>Held</th>
              <th className={clsx(head, "text-right")}>Net P/L</th>
              <th className={clsx(head, "text-right")}>R</th>
              <th className={head} />
            </tr>
          </thead>
          <tbody>
            {shown.length === 0 && (
              <tr>
                <td colSpan={12} className="px-2 py-3 text-center text-muted">
                  {closed.length ? "No trades match." : "Closed trades show up here."}
                </td>
              </tr>
            )}
            {shown.map((t) => (
              <Fragment key={t.trade}>
                <tr className="cursor-pointer border-b border-line/60 hover:bg-hover" onClick={() => setOpen(open === t.trade ? null : t.trade)}>
                  <td className={cell}>{open === t.trade ? <MdExpandLess size={14} /> : <MdExpandMore size={14} />}</td>
                  <td className={cell}>{t.trade}</td>
                  <td className={cell}>{symbolOf(t.instrumentId)}</td>
                  <td className={clsx(cell, t.side === "buy" ? "text-up" : "text-down")}>{t.side}</td>
                  <td className={cell}>{t.quantity}</td>
                  <td className={cell}>{price(t.entryPrice, t.instrumentId)}</td>
                  <td className={cell}>{price(t.exitPrice, t.instrumentId)}</td>
                  <td className={cell}>{utc(t.openedAt)}</td>
                  <td className={cell}>{duration(t.closedAt !== null ? t.closedAt - t.openedAt : null)}</td>
                  <td className={clsx(cell, "text-right", pnlClass(t.netPnl))}>{money(t.netPnl, true)}</td>
                  <td className={clsx(cell, "text-right")}>{t.rMultiple !== null ? `${t.rMultiple.toFixed(2)}R` : "–"}</td>
                  <td className={clsx(cell, "text-right")}>
                    <button
                      type="button"
                      disabled={!journal[t.trade]}
                      onClick={(e) => {
                        e.stopPropagation();
                        setDocumenting(t.trade);
                      }}
                      className="rounded border border-line px-1.5 text-[11px] text-fg hover:bg-hover disabled:opacity-40"
                    >
                      Review
                    </button>
                  </td>
                </tr>
                {open === t.trade && (
                  <tr className="border-b border-line/60 bg-sunken">
                    <td />
                    <td colSpan={11} className="px-2 py-1.5">
                      <div className="mb-1 flex flex-wrap gap-x-4 text-muted">
                        <span>Initial stop {price(t.initialStopLoss, t.instrumentId)}</span>
                        <span>Initial target {price(t.initialTakeProfit, t.instrumentId)}</span>
                        <span>Risk {money(t.riskAmount)}</span>
                        <span>Gross {money(t.grossPnl, true)}</span>
                        <span>Commission {money(t.commission)}</span>
                        <span>Spread {money(t.spreadCost)} · slippage {money(t.slippageCost)} (in the prices)</span>
                      </div>
                      <ul className="flex flex-col gap-0.5">
                        {t.executions?.map((e, i) => (
                          <li key={i} className="flex gap-3">
                            <span className="w-32">{utc(e.time)}</span>
                            <span className="w-20">{KIND[e.kind] ?? e.kind}</span>
                            <span className="w-12">{e.side}</span>
                            <span className="w-12">{e.quantity}</span>
                            <span className="w-24">@ {price(e.price, t.instrumentId)}</span>
                            {e.kind !== "entry" && <span className={pnlClass(e.pnl)}>{money(e.pnl, true)}</span>}
                          </li>
                        ))}
                      </ul>
                    </td>
                  </tr>
                )}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>
      {documenting !== null && journal[documenting] && (
        <TradeJournalDialog tradeId={journal[documenting]} number={documenting} onClose={() => setDocumenting(null)} />
      )}
    </div>
  );
}
