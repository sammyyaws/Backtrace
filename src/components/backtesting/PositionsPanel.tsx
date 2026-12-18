"use client";

import clsx from "clsx";
import { useState } from "react";
import { MdCheck, MdClose, MdEdit } from "react-icons/md";
import type { Order, Trade } from "@/lib/api/backtesting";
import { errorMessage, useTrading } from "@/lib/backtesting/useTrading";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { setInstrument } from "@/store/slices/chartSlice";
import { money, parseLevel, pnlClass, price, symbolOf } from "./format";
import TradeJournalDialog from "./TradeJournalDialog";
import { useJournalLink } from "./useJournalLink";

const cell = "px-2 py-1 whitespace-nowrap";
const head = "px-2 py-1 text-left font-normal text-muted whitespace-nowrap";

/** Open trades and pending orders of the open session, with close, partial close and SL/TP edits. */
export default function PositionsPanel() {
  const positions = useAppSelector((s) => s.backtest.positions);
  const orders = useAppSelector((s) => s.backtest.orders);
  const account = useAppSelector((s) => s.backtest.account);
  const { canTrade, close, cancel } = useTrading();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const journal = useJournalLink();
  const [documenting, setDocumenting] = useState<number | null>(null);

  const act = async (id: string, fn: () => Promise<unknown>) => {
    setBusy(id);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(null);
    }
  };

  const partial = (t: Trade) => {
    const text = window.prompt(`Close how many of the ${t.remaining} lots of trade #${t.trade}?`, String(t.remaining / 2));
    if (text === null) return;
    const n = Number(text);
    if (!(n > 0)) return setError("Enter a size above 0.");
    void act(`t${t.trade}`, () => close(t.trade, n));
  };

  return (
    <div className="flex flex-col gap-2 p-2 text-xs">
      {account && (
        <div className="flex flex-wrap gap-x-4 gap-y-1 px-1 tabular-nums">
          <Stat label="Balance" value={money(account.balance)} />
          <Stat label="Equity" value={money(account.equity)} />
          <Stat label="Open P/L" value={money(account.unrealized, true)} className={pnlClass(account.unrealized)} />
          <Stat label="Margin" value={money(account.marginUsed)} />
          <Stat label="Free margin" value={money(account.freeMargin)} />
          <Stat label="Open risk" value={money(account.openRisk)} />
        </div>
      )}
      {error && <p className="px-1 text-danger">{error}</p>}

      <div className="overflow-x-auto">
        <table className="w-full border-collapse tabular-nums">
          <thead>
            <tr className="border-b border-line">
              <th className={head}>#</th>
              <th className={head}>Symbol</th>
              <th className={head}>Side</th>
              <th className={head}>Lots</th>
              <th className={head}>Entry</th>
              <th className={head}>Stop-loss</th>
              <th className={head}>Take-profit</th>
              <th className={clsx(head, "text-right")}>P/L</th>
              <th className={head} />
            </tr>
          </thead>
          <tbody>
            {positions.length === 0 && orders.length === 0 && (
              <tr>
                <td colSpan={9} className="px-2 py-3 text-center text-muted">
                  No open trades or pending orders.
                </td>
              </tr>
            )}
            {positions.map((t) => (
              <PositionRow key={t.trade} t={t} canTrade={canTrade} busy={busy === `t${t.trade}`} hasJournal={!!journal[t.trade]}
                onClose={() => void act(`t${t.trade}`, () => close(t.trade))} onPartial={() => partial(t)} onError={setError}
                onJournal={() => setDocumenting(t.trade)} />
            ))}
            {orders.map((o) => (
              <OrderRow key={o.id} o={o} canTrade={canTrade} busy={busy === o.id} onCancel={() => void act(o.id, () => cancel(o.id))} />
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

function Stat({ label, value, className }: { label: string; value: string; className?: string }) {
  return (
    <span>
      <span className="text-muted">{label} </span>
      <span className={clsx("text-fg", className)}>{value}</span>
    </span>
  );
}

function SymbolCell({ instrumentId }: { instrumentId: string }) {
  const dispatch = useAppDispatch();
  return (
    <button type="button" className="hover:text-accent" title="Show on the chart" onClick={() => dispatch(setInstrument(instrumentId))}>
      {symbolOf(instrumentId)}
    </button>
  );
}

function PositionRow({ t, canTrade, busy, hasJournal, onClose, onPartial, onError, onJournal }: {
  t: Trade; canTrade: boolean; busy: boolean; hasJournal: boolean; onClose: () => void; onPartial: () => void;
  onError: (e: string | null) => void; onJournal: () => void;
}) {
  const { modifyTrade } = useTrading();
  const [editing, setEditing] = useState(false);
  const [sl, setSl] = useState("");
  const [tp, setTp] = useState("");

  const save = async () => {
    const stopLoss = parseLevel(sl);
    const takeProfit = parseLevel(tp);
    if ((stopLoss !== null && !Number.isFinite(stopLoss)) || (takeProfit !== null && !Number.isFinite(takeProfit))) {
      return onError("Stop-loss and take-profit must be numbers (empty removes one).");
    }
    try {
      await modifyTrade(t.trade, { stopLoss, takeProfit });
      setEditing(false);
      onError(null);
    } catch (e) {
      onError(errorMessage(e));
    }
  };

  const level = "h-6 w-24 rounded border border-line bg-surface px-1 text-xs text-fg";
  return (
    <tr className="border-b border-line/60">
      <td className={cell}>{t.trade}</td>
      <td className={cell}><SymbolCell instrumentId={t.instrumentId} /></td>
      <td className={clsx(cell, t.side === "buy" ? "text-up" : "text-down")}>{t.side}</td>
      <td className={cell}>{t.remaining}</td>
      <td className={cell}>{price(t.entryPrice, t.instrumentId)}</td>
      {editing ? (
        <>
          <td className={cell}><input aria-label="Stop-loss" value={sl} onChange={(e) => setSl(e.target.value)} className={level} /></td>
          <td className={cell}><input aria-label="Take-profit" value={tp} onChange={(e) => setTp(e.target.value)} className={level} /></td>
        </>
      ) : (
        <>
          <td className={cell}>{price(t.stopLoss, t.instrumentId)}</td>
          <td className={cell}>{price(t.takeProfit, t.instrumentId)}</td>
        </>
      )}
      <td className={clsx(cell, "text-right", pnlClass(t.unrealizedPnl))}>{money(t.unrealizedPnl, true)}</td>
      <td className={clsx(cell, "text-right")}>
        {editing ? (
          <span className="inline-flex gap-1">
            <button type="button" aria-label="Save levels" onClick={() => void save()} className="rounded p-0.5 text-accent hover:bg-hover"><MdCheck size={16} /></button>
            <button type="button" aria-label="Cancel edit" onClick={() => setEditing(false)} className="rounded p-0.5 text-muted hover:bg-hover"><MdClose size={16} /></button>
          </span>
        ) : (
          <span className="inline-flex gap-1">
            <button
              type="button"
              aria-label={`Edit stop-loss and take-profit of trade ${t.trade}`}
              disabled={!canTrade}
              onClick={() => {
                setSl(t.stopLoss === null ? "" : String(t.stopLoss));
                setTp(t.takeProfit === null ? "" : String(t.takeProfit));
                setEditing(true);
              }}
              className="rounded p-0.5 text-muted hover:bg-hover hover:text-fg disabled:opacity-40"
            >
              <MdEdit size={15} />
            </button>
            <button type="button" disabled={!hasJournal} onClick={onJournal} title="Notes, screenshots, emotions" className="rounded border border-line px-1.5 text-[11px] text-fg hover:bg-hover disabled:opacity-40">
              Journal
            </button>
            <button type="button" disabled={!canTrade || busy} onClick={onPartial} className="rounded border border-line px-1.5 text-[11px] text-fg hover:bg-hover disabled:opacity-40">
              Part
            </button>
            <button type="button" disabled={!canTrade || busy} onClick={onClose} className="rounded border border-line px-1.5 text-[11px] text-fg hover:bg-hover disabled:opacity-40">
              Close
            </button>
          </span>
        )}
      </td>
    </tr>
  );
}

function OrderRow({ o, canTrade, busy, onCancel }: { o: Order; canTrade: boolean; busy: boolean; onCancel: () => void }) {
  return (
    <tr className="border-b border-line/60 text-fg-soft">
      <td className={cell}>{o.addTo ? `+${o.addTo}` : "–"}</td>
      <td className={cell}><SymbolCell instrumentId={o.instrumentId} /></td>
      <td className={clsx(cell, o.side === "buy" ? "text-up" : "text-down")}>
        {o.side} {o.type}
      </td>
      <td className={cell}>{o.quantity}</td>
      <td className={cell}>{price(o.price, o.instrumentId)}</td>
      <td className={cell}>{price(o.stopLoss, o.instrumentId)}</td>
      <td className={cell}>{price(o.takeProfit, o.instrumentId)}</td>
      <td className={clsx(cell, "text-right text-muted")}>pending</td>
      <td className={clsx(cell, "text-right")}>
        <button type="button" disabled={!canTrade || busy} onClick={onCancel} className="rounded border border-line px-1.5 text-[11px] text-fg hover:bg-hover disabled:opacity-40">
          Cancel
        </button>
      </td>
    </tr>
  );
}
