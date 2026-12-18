"use client";

import clsx from "clsx";
import { useState } from "react";
import { MdDeleteOutline } from "react-icons/md";
import { createTrade, type Direction, type Execution } from "@/lib/api/journal";
import { errorMessage } from "@/lib/backtesting/useTrading";
import SymbolPicker from "@/components/workspace/SymbolPicker";
import { area, button, Field, input, primary, SESSIONS } from "./ui";
import { useJournalLabels } from "./useJournalLabels";

const toUnix = (v: string) => (v ? Math.floor(Date.parse(`${v}:00Z`) / 1000) : NaN);

/**
 * A trade recorded by hand (journal spec 3.1): from its entries and exits (P/L worked out), or with the
 * result typed in. Either way it can carry stop-loss, take-profit and risk, so R can be worked out.
 */
export default function NewTradeForm({ onCreated }: { onCreated: (id: string) => void }) {
  const labels = useJournalLabels();
  const [instrument, setInstrument] = useState<{ id: string; symbol: string } | null>(null);
  const [symbol, setSymbol] = useState("");
  const [direction, setDirection] = useState<Direction>("long");
  const [mode, setMode] = useState<"fills" | "result">("fills");
  const [fills, setFills] = useState<{ kind: "entry" | "exit"; price: string; quantity: string; time: string; commission: string }[]>([
    { kind: "entry", price: "", quantity: "", time: "", commission: "" },
  ]);
  const [f, setF] = useState({ netPnl: "", status: "closed", entryTime: "", exitTime: "", stopLoss: "", takeProfit: "", riskAmount: "",
    strategyId: "", setupId: "", tradingSession: "", timeframe: "", entryReason: "" });  // prettier-ignore
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value });
  const numOrNull = (v: string) => (v.trim() === "" ? null : Number(v));

  const submit = async () => {
    setError(null);
    const sym = instrument?.symbol ?? symbol.trim().toUpperCase();
    if (!sym) return setError("Pick or type a symbol.");
    let executions: Execution[] = [];
    if (mode === "fills") {
      executions = fills.filter((x) => x.price || x.quantity).map((x) => ({
        kind: x.kind, price: Number(x.price), quantity: Number(x.quantity), time: toUnix(x.time), commission: Number(x.commission) || 0,
      }));  // prettier-ignore
      if (!executions.some((e) => e.kind === "entry")) return setError("Add at least one entry.");
      if (executions.some((e) => !(e.price > 0) || !(e.quantity > 0) || !Number.isFinite(e.time))) return setError("Every fill needs a price, a size and a time.");
    } else if (f.status === "closed" && f.netPnl.trim() === "") return setError("Type the net P/L.");
    setSaving(true);
    try {
      const t = await createTrade({
        instrumentId: instrument?.id ?? null, symbol: sym, direction, source: "manual",
        status: mode === "result" ? (f.status as "closed" | "open") : undefined,
        pnlIsManual: mode === "result", netPnl: mode === "result" ? numOrNull(f.netPnl) : undefined,
        entryTime: mode === "result" && f.entryTime ? toUnix(f.entryTime) : undefined,
        exitTime: mode === "result" && f.exitTime ? toUnix(f.exitTime) : undefined,
        stopLoss: numOrNull(f.stopLoss), takeProfit: numOrNull(f.takeProfit), riskAmount: numOrNull(f.riskAmount),
        strategyId: f.strategyId || null, setupId: f.setupId || null, tradingSession: f.tradingSession, timeframe: f.timeframe,
        entryReason: f.entryReason, executions,
      } as Parameters<typeof createTrade>[0]);  // prettier-ignore
      onCreated(t.id);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex flex-col gap-3">
      <div className="grid gap-3 md:grid-cols-2">
        <div className="flex flex-col gap-2">
          <Field label="Symbol">
            {instrument ? (
              <div className="flex items-center gap-2">
                <span className="text-sm font-medium text-fg">{instrument.symbol}</span>
                <button type="button" onClick={() => setInstrument(null)} className={button}>Change</button>
              </div>
            ) : (
              <input value={symbol} onChange={(e) => setSymbol(e.target.value)} placeholder="Type a symbol, or pick one below" className={input} />
            )}
          </Field>
          {!instrument && (
            <div className="rounded border border-line">
              <SymbolPicker backtesting placeholder="Search the catalog…" listClassName="max-h-40" onPick={(i) => setInstrument({ id: i.id, symbol: i.symbol })} />
            </div>
          )}
        </div>
        <div className="flex flex-col gap-2">
          <div className="grid grid-cols-2 gap-1" role="radiogroup" aria-label="Direction">
            {(["long", "short"] as const).map((d) => (
              <button key={d} type="button" role="radio" aria-checked={direction === d} onClick={() => setDirection(d)}
                      className={clsx("h-8 rounded border text-sm capitalize", direction === d ? (d === "long" ? "border-up bg-up text-on-accent" : "border-down bg-down text-on-accent") : "border-line text-muted")}>
                {d}
              </button>
            ))}
          </div>
          <div className="grid grid-cols-2 gap-1" role="radiogroup" aria-label="How to record">
            {([["fills", "Entries and exits"], ["result", "Type the result"]] as const).map(([m, label]) => (
              <button key={m} type="button" role="radio" aria-checked={mode === m} onClick={() => setMode(m)}
                      className={clsx("h-8 rounded border text-xs", mode === m ? "border-accent bg-accent text-on-accent" : "border-line text-muted")}>
                {label}
              </button>
            ))}
          </div>
          <div className="grid grid-cols-3 gap-2">
            <Field label="Stop-loss"><input inputMode="decimal" value={f.stopLoss} onChange={set("stopLoss")} className={input} /></Field>
            <Field label="Take-profit"><input inputMode="decimal" value={f.takeProfit} onChange={set("takeProfit")} className={input} /></Field>
            <Field label="Risk ($)"><input inputMode="decimal" value={f.riskAmount} onChange={set("riskAmount")} placeholder="from the stop" className={input} /></Field>
          </div>
        </div>
      </div>

      {mode === "fills" ? (
        <div className="flex flex-col gap-1">
          {fills.map((x, i) => (
            <div key={i} className="grid grid-cols-[6rem_1fr_1fr_1fr_1.4fr_auto] items-end gap-2">
              <Field label="Kind">
                <select value={x.kind} onChange={(e) => setFills(fills.map((y, j) => (j === i ? { ...y, kind: e.target.value as "entry" | "exit" } : y)))} className={input}>
                  <option value="entry">Entry</option>
                  <option value="exit">Exit</option>
                </select>
              </Field>
              {(["price", "quantity", "commission"] as const).map((k) => (
                <Field key={k} label={k === "quantity" ? "Size" : k[0].toUpperCase() + k.slice(1)}>
                  <input inputMode="decimal" value={x[k]} onChange={(e) => setFills(fills.map((y, j) => (j === i ? { ...y, [k]: e.target.value } : y)))} className={input} />
                </Field>
              ))}
              <Field label="Time (UTC)">
                <input type="datetime-local" value={x.time} onChange={(e) => setFills(fills.map((y, j) => (j === i ? { ...y, time: e.target.value } : y)))} className={input} />
              </Field>
              <button type="button" aria-label="Remove fill" disabled={fills.length === 1} onClick={() => setFills(fills.filter((_, j) => j !== i))}
                      className="mb-1.5 text-muted hover:text-danger disabled:opacity-30"><MdDeleteOutline size={16} /></button>
            </div>
          ))}
          <div className="flex gap-2">
            <button type="button" onClick={() => setFills([...fills, { kind: "entry", price: "", quantity: "", time: fills.at(-1)?.time ?? "", commission: "" }])} className={button}>+ Entry</button>
            <button type="button" onClick={() => setFills([...fills, { kind: "exit", price: "", quantity: "", time: fills.at(-1)?.time ?? "", commission: "" }])} className={button}>+ Exit</button>
            <span className="self-center text-[11px] text-muted">With exits for the whole size the trade is closed and its P/L worked out.</span>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
          <Field label="Status">
            <select value={f.status} onChange={set("status")} className={input}>
              <option value="closed">Closed</option>
              <option value="open">Open</option>
              <option value="planned">Planned</option>
            </select>
          </Field>
          <Field label="Net P/L ($)"><input inputMode="decimal" value={f.netPnl} onChange={set("netPnl")} className={input} /></Field>
          <Field label="Entry (UTC)"><input type="datetime-local" value={f.entryTime} onChange={set("entryTime")} className={input} /></Field>
          <Field label="Exit (UTC)"><input type="datetime-local" value={f.exitTime} onChange={set("exitTime")} className={input} /></Field>
        </div>
      )}

      <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
        <Field label="Strategy">
          <select value={f.strategyId} onChange={set("strategyId")} className={input}>
            <option value="">None</option>
            {labels.strategies.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </Field>
        <Field label="Setup">
          <select value={f.setupId} onChange={set("setupId")} className={input}>
            <option value="">None</option>
            {labels.setups.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </Field>
        <Field label="Session">
          <select value={f.tradingSession} onChange={set("tradingSession")} className={input}>
            <option value="">–</option>
            {SESSIONS.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
          </select>
        </Field>
        <Field label="Timeframe"><input value={f.timeframe} maxLength={4} onChange={set("timeframe")} placeholder="15m" className={input} /></Field>
        <Field label="Why I entered" className="col-span-2 md:col-span-4"><textarea value={f.entryReason} rows={2} onChange={set("entryReason")} className={area} /></Field>
      </div>
      {error && <p className="text-xs text-danger">{error}</p>}
      <div><button type="button" disabled={saving} onClick={() => void submit()} className={primary}>{saving ? "Saving…" : "Save trade"}</button></div>
      <p className="text-[11px] text-muted">After saving, open the trade to add notes, screenshots, emotions, mistakes and a review.</p>
    </div>
  );
}
