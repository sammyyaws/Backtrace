"use client";

import { useEffect, useState } from "react";
import { getSession, updateSession, type BacktestSession } from "@/lib/api/backtesting";
import { errorMessage } from "@/lib/backtesting/useTrading";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { tradesChanged } from "@/store/slices/backtestSlice";
import { symbolOf } from "./format";

/**
 * Execution settings of the open session: leverage, default risk, commission, slippage, and a spread
 * per symbol (empty: the instrument's typical spread). Changes apply to fills from now on.
 */
export default function SettingsPanel() {
  const dispatch = useAppDispatch();
  const sessionId = useAppSelector((s) => s.replay.session?.id ?? null);
  const readOnly = useAppSelector((s) => s.backtest.readOnly);
  const [session, setSession] = useState<BacktestSession | null>(null);
  const [form, setForm] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    if (!sessionId) return;
    let live = true;
    getSession(sessionId)
      .then((s) => {
        if (!live) return;
        setSession(s);
        setForm({
          name: s.name,
          description: s.description,
          strategy: s.strategy,
          leverage: String(s.leverage),
          riskPercent: String(s.riskPercent),
          commissionPerLot: String(s.commissionPerLot),
          slippageTicks: String(s.slippageTicks),
          ...Object.fromEntries(s.symbols.map((x) => [`spread:${x.instrumentId}`, x.spread === null || x.spread === undefined ? "" : String(x.spread)])),
        });
      })
      .catch((e) => live && setNote({ ok: false, text: errorMessage(e) }));
    return () => {
      live = false;
    };
  }, [sessionId]);

  if (!session) return <p className="p-3 text-xs text-muted">{note?.text ?? "Loading…"}</p>;

  const set = (k: string) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setNote(null);
    try {
      const patch = readOnly
        ? { name: form.name, description: form.description, strategy: form.strategy }
        : {
            name: form.name,
            description: form.description,
            strategy: form.strategy,
            leverage: Number(form.leverage),
            riskPercent: Number(form.riskPercent),
            commissionPerLot: Number(form.commissionPerLot),
            slippageTicks: Number(form.slippageTicks),
            symbols: session.symbols.map((s) => {
              const text = form[`spread:${s.instrumentId}`]?.trim() ?? "";
              return { ...s, spread: text === "" ? null : Number(text) };
            }),
          };
      setSession(await updateSession(session.id, patch));
      dispatch(tradesChanged());
      setNote({ ok: true, text: "Saved. New settings apply to fills from now on." });
    } catch (err) {
      setNote({ ok: false, text: errorMessage(err) });
    } finally {
      setSaving(false);
    }
  };

  const field = "h-7 rounded border border-line bg-surface px-1.5 text-xs text-fg disabled:opacity-50";
  const label = "flex flex-col gap-0.5 text-[11px] text-muted";
  return (
    <form onSubmit={save} className="flex flex-col gap-3 p-3 text-xs">
      <div className="grid gap-2 sm:grid-cols-3">
        <label className={label}>
          Name
          <input value={form.name} maxLength={80} onChange={set("name")} className={field} />
        </label>
        <label className={label}>
          Strategy
          <input value={form.strategy} maxLength={80} onChange={set("strategy")} placeholder="e.g. London breakout" className={field} />
        </label>
        <label className={`${label} sm:row-span-2`}>
          Description
          <textarea value={form.description} maxLength={2000} onChange={set("description")} rows={3} className="rounded border border-line bg-surface p-1.5 text-xs text-fg" />
        </label>
      </div>
      <fieldset disabled={readOnly} className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <label className={label}>
          Leverage (1:x)
          <input type="number" min={1} max={1000} value={form.leverage} onChange={set("leverage")} className={field} />
        </label>
        <label className={label}>
          Default risk %
          <input type="number" min={0} max={100} step="any" value={form.riskPercent} onChange={set("riskPercent")} className={field} />
        </label>
        <label className={label}>
          Commission / lot / side ($)
          <input type="number" min={0} step="any" value={form.commissionPerLot} onChange={set("commissionPerLot")} className={field} />
        </label>
        <label className={label}>
          Slippage (ticks)
          <input type="number" min={0} max={1000} value={form.slippageTicks} onChange={set("slippageTicks")} className={field} />
        </label>
        {session.symbols.map((s) => (
          <label key={s.instrumentId} className={label}>
            Spread {symbolOf(s.instrumentId)}
            <input inputMode="decimal" value={form[`spread:${s.instrumentId}`] ?? ""} onChange={set(`spread:${s.instrumentId}`)} placeholder="typical" className={field} />
          </label>
        ))}
      </fieldset>
      <div className="flex items-center gap-3">
        <button type="submit" disabled={saving} className="rounded bg-accent px-3 py-1.5 text-xs font-medium text-on-accent hover:opacity-90 disabled:opacity-50">
          {saving ? "Saving…" : "Save settings"}
        </button>
        {note && <span className={note.ok ? "text-muted" : "text-danger"}>{note.text}</span>}
      </div>
    </form>
  );
}
