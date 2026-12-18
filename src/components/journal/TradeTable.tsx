"use client";

import clsx from "clsx";
import { useCallback, useEffect, useState } from "react";
import { listTrades, type JournalTrade, type TradeFilters } from "@/lib/api/journal";
import { errorMessage } from "@/lib/backtesting/useTrading";
import { money, pnlClass, utc } from "@/components/backtesting/format";
import TradeJournal from "./TradeJournal";
import { Modal, sessionLabel } from "./ui";

const COLS: { key: string; label: string; sort?: string }[] = [
  { key: "entry", label: "Entry (UTC)", sort: "entry" },
  { key: "symbol", label: "Symbol", sort: "symbol" },
  { key: "direction", label: "Side" },
  { key: "source", label: "Source" },
  { key: "strategy", label: "Strategy / setup" },
  { key: "session", label: "Session" },
  { key: "status", label: "Status" },
  { key: "pnl", label: "Net P/L", sort: "pnl" },
  { key: "r", label: "R" },
  { key: "rating", label: "Rating" },
];

/** Journal trades for some filters, sortable and paged; a row opens the trade's journal. */
export default function TradeTable({ filters, compact, refresh = 0 }: { filters: TradeFilters; compact?: boolean; refresh?: number }) {
  const [sort, setSort] = useState("-entry");
  const [page, setPage] = useState(1);
  const [data, setData] = useState<{ count: number; results: JournalTrade[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<JournalTrade | null>(null);
  const [tick, setTick] = useState(0);
  const size = compact ? 20 : 50;

  useEffect(() => {
    let live = true;
    listTrades(filters, { sort, page, pageSize: size })
      .then((r) => live && (setData(r), setError(null)))
      .catch((e) => live && setError(errorMessage(e)));
    return () => {
      live = false;
    };
  }, [filters, sort, page, size, refresh, tick]);
  const reload = useCallback(() => setTick((t) => t + 1), []);

  if (error) return <p className="text-xs text-danger">{error}</p>;
  if (!data) return <p className="text-xs text-muted">Loading…</p>;
  const pages = Math.max(1, Math.ceil(data.count / size));

  return (
    <div className="flex flex-col gap-2">
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-xs tabular-nums">
          <thead>
            <tr className="border-b border-line text-left text-muted">
              {COLS.map((c) => (
                <th key={c.key} className="whitespace-nowrap px-2 py-1 font-normal">
                  {c.sort ? (
                    <button type="button" className="hover:text-fg" onClick={() => {
                      setSort(sort === `-${c.sort}` ? c.sort! : `-${c.sort}`);
                      setPage(1);
                    }}>
                      {c.label}{sort.replace("-", "") === c.sort ? (sort.startsWith("-") ? " ↓" : " ↑") : ""}
                    </button>
                  ) : c.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {data.results.length === 0 && (
              <tr><td colSpan={COLS.length} className="px-2 py-4 text-center text-muted">No trades match.</td></tr>
            )}
            {data.results.map((t) => (
              <tr key={t.id} onClick={() => setOpen(t)} className="cursor-pointer border-b border-line/60 hover:bg-hover">
                <td className="whitespace-nowrap px-2 py-1">{utc(t.entryTime)}</td>
                <td className="px-2 py-1 font-medium text-fg">{t.symbol}</td>
                <td className={clsx("px-2 py-1", t.direction === "long" ? "text-up" : "text-down")}>{t.direction}</td>
                <td className="px-2 py-1 text-muted">{t.source}</td>
                <td className="px-2 py-1">{[t.strategy, t.setup].filter(Boolean).join(" / ") || "–"}</td>
                <td className="px-2 py-1">{sessionLabel(t.tradingSession)}</td>
                <td className="px-2 py-1 text-muted">{t.status}</td>
                <td className={clsx("whitespace-nowrap px-2 py-1", pnlClass(t.netPnl))}>
                  {t.netPnl === null ? "–" : `${money(t.netPnl, true)}${t.currency !== "USD" ? ` ${t.currency}` : ""}`}
                </td>
                <td className="px-2 py-1">{t.rMultiple === null ? "–" : `${t.rMultiple.toFixed(2)}R`}</td>
                <td className="px-2 py-1">{t.rating === null ? "–" : `${t.rating.toFixed(1)}★`}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {pages > 1 && (
        <div className="flex items-center gap-2 text-xs">
          <button type="button" disabled={page <= 1} onClick={() => setPage(page - 1)} className="rounded border border-line px-2 py-0.5 disabled:opacity-40">Previous</button>
          <span className="text-muted">Page {page} of {pages} · {data.count} trades</span>
          <button type="button" disabled={page >= pages} onClick={() => setPage(page + 1)} className="rounded border border-line px-2 py-0.5 disabled:opacity-40">Next</button>
        </div>
      )}
      {open && (
        <Modal title={`${open.symbol} ${open.direction} · ${utc(open.entryTime)}`} onClose={() => { setOpen(null); reload(); }} wide>
          <TradeJournal tradeId={open.id} />
        </Modal>
      )}
    </div>
  );
}
