"use client";

import clsx from "clsx";
import { useEffect, useMemo, useState } from "react";
import { getQuote, type OrderType, type Quote, type Side } from "@/lib/api/backtesting";
import { levelProblem, lotsForRisk, marginFor, marketEntry, moneyFor, riskReward } from "@/lib/backtesting/sizing";
import { errorMessage, useTrading } from "@/lib/backtesting/useTrading";
import { useAppSelector } from "@/store/hooks";
import { money, parseLevel, price, symbolOf } from "./format";

const TYPES: { id: OrderType; label: string }[] = [
  { id: "market", label: "Market" },
  { id: "limit", label: "Limit" },
  { id: "stop", label: "Stop" },
];

/**
 * Order ticket for the symbol on the chart: buy or sell at market, or a limit / stop order, with
 * stop-loss, take-profit and a size worked out from the money at risk. The estimates come from the
 * engine's price at the session clock; the fill itself is made by the backend.
 */
export default function OrderTicket() {
  const sessionId = useAppSelector((s) => s.replay.session?.id ?? null);
  const symbols = useAppSelector((s) => s.replay.session?.symbols);
  const instrumentId = useAppSelector((s) => s.chart.instrumentId);
  const processedUntil = useAppSelector((s) => s.backtest.processedUntil);
  const account = useAppSelector((s) => s.backtest.account);
  const leverage = useAppSelector((s) => s.backtest.leverage);
  const defaultRisk = useAppSelector((s) => s.backtest.riskPercent);
  const { canTrade, reviewing, readOnly, place } = useTrading();

  const [side, setSide] = useState<Side>("buy");
  const [type, setType] = useState<OrderType>("market");
  const [lots, setLots] = useState("0.10");
  const [entryText, setEntryText] = useState("");
  const [slText, setSlText] = useState("");
  const [tpText, setTpText] = useState("");
  const [riskText, setRiskText] = useState<string | null>(null);
  const [quote, setQuote] = useState<{ key: string; quote: Quote | null; error: string | null } | null>(null);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const inSession = !!symbols?.some((s) => s.instrumentId === instrumentId);
  const quoteKey = `${sessionId}|${instrumentId}|${processedUntil}`;

  // The price at the engine's time, for the estimates.
  useEffect(() => {
    if (!sessionId || !inSession || processedUntil === null) return;
    let live = true;
    const timer = setTimeout(() => {
      getQuote(sessionId, instrumentId)
        .then((q) => live && setQuote({ key: quoteKey, quote: q, error: null }))
        .catch((e) => live && setQuote({ key: quoteKey, quote: null, error: errorMessage(e) }));
    }, 250);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [sessionId, instrumentId, inSession, processedUntil, quoteKey]);

  const q = quote?.quote && quote.quote.instrumentId === instrumentId ? quote.quote : null;
  const quantity = Number(lots);
  const entry = type === "market" ? (q ? marketEntry(q, side) : null) : parseLevel(entryText);
  const sl = parseLevel(slText);
  const tp = parseLevel(tpText);
  const riskPercent = riskText === null ? defaultRisk : Number(riskText);

  const estimates = useMemo(() => {
    if (!q || entry === null || !Number.isFinite(entry) || !(quantity > 0)) return null;
    const risk = sl !== null && Number.isFinite(sl) ? moneyFor(q, entry - sl, quantity) : null;
    const reward = tp !== null && Number.isFinite(tp) ? moneyFor(q, tp - entry, quantity) : null;
    return {
      risk,
      reward,
      rr: riskReward(entry, sl, tp),
      margin: marginFor(q, entry, quantity, leverage),
      problem: levelProblem(side, entry, sl, tp),
    };
  }, [q, entry, quantity, sl, tp, side, leverage]);

  if (!inSession) {
    return <p className="p-3 text-xs text-muted">Pick one of the session&apos;s symbols on the chart to trade it.</p>;
  }

  const sizeFromRisk = () => {
    if (!q || entry === null || !account || !(riskPercent > 0)) return;
    const n = lotsForRisk(q, entry, sl, (account.balance * riskPercent) / 100);
    if (n === null) setError(sl === null ? "Set a stop-loss to size from risk." : "That risk is under the smallest size.");
    else {
      setLots(String(n));
      setError(null);
    }
  };

  const submit = async (orderSide: Side) => {
    setError(null);
    if (!(quantity > 0)) return setError("Set a size.");
    if (type !== "market" && (entry === null || !Number.isFinite(entry))) return setError("Set the order's price.");
    if ((sl !== null && !Number.isFinite(sl)) || (tp !== null && !Number.isFinite(tp))) return setError("Stop-loss and take-profit must be numbers.");
    const problem = entry !== null ? levelProblem(orderSide, entry, sl, tp) : null;
    if (problem) return setError(problem);
    setSending(true);
    try {
      await place({
        instrumentId,
        type,
        side: orderSide,
        quantity,
        price: type === "market" ? null : entry,
        stopLoss: sl,
        takeProfit: tp,
      });
      setEntryText("");
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setSending(false);
    }
  };

  const field = "h-7 w-full rounded border border-line bg-surface px-1.5 text-xs text-fg tabular-nums disabled:opacity-50";
  const label = "flex flex-col gap-0.5 text-[11px] text-muted";
  const blocked = readOnly
    ? "This session is completed."
    : reviewing
      ? "You're looking back. Go to the latest point to trade."
      : !canTrade
        ? "Loading the session…"
        : null;

  return (
    <div className="flex flex-col gap-2 p-3">
      <div className="flex items-baseline gap-2">
        <span className="text-sm font-semibold text-fg">{symbolOf(instrumentId)}</span>
        {q ? (
          <span className="text-xs tabular-nums text-fg-soft">
            <span className="text-down">{price(q.bid, instrumentId)}</span> / <span className="text-up">{price(q.ask, instrumentId)}</span>
          </span>
        ) : (
          <span className="text-xs text-muted">{quote?.error ?? "…"}</span>
        )}
      </div>

      <div className="grid grid-cols-2 gap-1" role="radiogroup" aria-label="Side">
        {(["sell", "buy"] as const).map((s) => (
          <button
            key={s}
            type="button"
            role="radio"
            aria-checked={side === s}
            onClick={() => setSide(s)}
            className={clsx(
              "h-8 rounded border text-sm font-semibold capitalize",
              side === s ? (s === "buy" ? "border-up bg-up text-on-accent" : "border-down bg-down text-on-accent") : "border-line text-muted hover:bg-hover",
            )}
          >
            {s}
          </button>
        ))}
      </div>

      <div className="flex gap-1" role="radiogroup" aria-label="Order type">
        {TYPES.map((t) => (
          <button
            key={t.id}
            type="button"
            role="radio"
            aria-checked={type === t.id}
            onClick={() => setType(t.id)}
            className={clsx(
              "h-7 flex-1 rounded border text-xs",
              type === t.id ? "border-accent bg-accent text-on-accent" : "border-line text-muted hover:bg-hover",
            )}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-2 gap-2">
        <label className={label}>
          Size (lots)
          <input inputMode="decimal" value={lots} onChange={(e) => setLots(e.target.value)} className={field} />
        </label>
        {type !== "market" ? (
          <label className={label}>
            {type === "limit" ? "Limit price" : "Stop price"}
            <input inputMode="decimal" value={entryText} onChange={(e) => setEntryText(e.target.value)} placeholder={q ? price(q.bid, instrumentId) : ""} className={field} />
          </label>
        ) : (
          <label className={label}>
            Risk % of balance
            <div className="flex gap-1">
              <input inputMode="decimal" value={riskText ?? String(defaultRisk)} onChange={(e) => setRiskText(e.target.value)} className={field} />
              <button type="button" title="Size from risk and stop-loss" onClick={sizeFromRisk} className="h-7 shrink-0 rounded border border-line px-1.5 text-[11px] text-fg hover:bg-hover">
                Size
              </button>
            </div>
          </label>
        )}
        <label className={label}>
          Stop-loss
          <input inputMode="decimal" value={slText} onChange={(e) => setSlText(e.target.value)} placeholder="none" className={field} />
        </label>
        <label className={label}>
          Take-profit
          <input inputMode="decimal" value={tpText} onChange={(e) => setTpText(e.target.value)} placeholder="none" className={field} />
        </label>
      </div>

      {estimates && (
        <dl className="grid grid-cols-2 gap-x-3 gap-y-0.5 text-[11px]">
          <dt className="text-muted">Risk</dt>
          <dd className="text-right tabular-nums text-fg">
            {estimates.risk !== null ? `${money(estimates.risk)}${account ? ` (${((estimates.risk / account.balance) * 100).toFixed(2)}%)` : ""}` : "–"}
          </dd>
          <dt className="text-muted">Reward</dt>
          <dd className="text-right tabular-nums text-fg">{money(estimates.reward)}</dd>
          <dt className="text-muted">Reward : risk</dt>
          <dd className="text-right tabular-nums text-fg">{estimates.rr !== null ? `${estimates.rr.toFixed(2)} : 1` : "–"}</dd>
          <dt className="text-muted">Margin (1:{leverage})</dt>
          <dd className="text-right tabular-nums text-fg">{money(estimates.margin)}</dd>
        </dl>
      )}

      {(error || blocked) && <p className={clsx("text-[11px]", error ? "text-danger" : "text-muted")}>{error ?? blocked}</p>}

      <button
        type="button"
        disabled={!canTrade || sending}
        onClick={() => void submit(side)}
        className={clsx("h-9 rounded text-sm font-semibold text-on-accent hover:opacity-90 disabled:opacity-40", side === "buy" ? "bg-up" : "bg-down")}
      >
        {sending ? "Sending…" : `${side === "buy" ? "Buy" : "Sell"}${type !== "market" ? ` ${type}` : ""} ${lots} ${symbolOf(instrumentId)}`}
      </button>
      <p className="text-[10px] text-muted">Simulated fills on historical prices, not a broker execution.</p>
    </div>
  );
}
