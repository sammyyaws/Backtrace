"use client";

import clsx from "clsx";
import { useEffect, useState } from "react";
import { MdDeleteOutline } from "react-icons/md";
import { deleteSetup, deleteStrategy, getStrategy, saveSetup, saveStrategy, type Strategy } from "@/lib/api/journal";
import { errorMessage } from "@/lib/backtesting/useTrading";
import { money, pnlClass } from "@/components/backtesting/format";
import { BreakdownTable, Metric } from "./Dashboard";
import { area, button, Field, input, primary, Section, SESSIONS } from "./ui";
import { useJournalLabels } from "./useJournalLabels";

const list = (v: string) => v.split(",").map((x) => x.trim()).filter(Boolean);

/** Strategies and their setups (spec 10), each with its rules and its performance. */
export default function StrategiesView() {
  const labels = useJournalLabels();
  const [current, setCurrent] = useState<Partial<Strategy> | null>(null);
  const [state, setState] = useState<{ ok: boolean; text: string } | null>(null);
  const [newSetup, setNewSetup] = useState("");

  const currentId = current?.id;
  useEffect(() => {
    let live = true;
    if (currentId) getStrategy(currentId).then((s) => live && setCurrent(s)).catch(() => undefined);
    return () => {
      live = false;
    };
  }, [currentId]);

  const save = async () => {
    if (!current?.name?.trim()) return setState({ ok: false, text: "Give it a name." });
    try {
      const { performance: _p, ...body } = current;
      void _p;
      const saved = await saveStrategy(body);
      labels.reload();
      setCurrent({ ...current, ...saved });
      setState({ ok: true, text: "Saved." });
    } catch (e) {
      setState({ ok: false, text: errorMessage(e) });
    }
  };
  const remove = async () => {
    if (!current?.id || !window.confirm(`Delete "${current.name}"? Trades keep their records, without this strategy.`)) return;
    await deleteStrategy(current.id);
    labels.reload();
    setCurrent(null);
  };
  const set = (k: keyof Strategy) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setCurrent({ ...current, [k]: e.target.value });
  const p = current?.performance;

  return (
    <div className="flex flex-col gap-3 lg:flex-row">
      <aside className="flex shrink-0 flex-col gap-1 lg:w-52">
        <button type="button" onClick={() => { setCurrent({ name: "", timeframes: [], instruments: [], sessions: [], isActive: true }); setState(null); }} className={button}>
          New strategy
        </button>
        {labels.strategies.map((s) => (
          <button key={s.id} type="button" onClick={() => { setCurrent(s); setState(null); }}
                  className={clsx("rounded px-2 py-1 text-left text-sm", current?.id === s.id ? "bg-hover text-fg" : "text-muted hover:bg-hover", !s.isActive && "line-through")}>
            {s.name}
          </button>
        ))}
        {labels.strategies.length === 0 && <p className="text-xs text-muted">No strategies yet. A backtest session&apos;s strategy name creates one.</p>}
      </aside>
      {current && (
        <div className="flex min-w-0 flex-1 flex-col gap-3">
          <Section title={current.id ? current.name || "Strategy" : "New strategy"} actions={
            <>
              {current.id && <button type="button" onClick={() => void remove()} className={clsx(button, "text-danger")}>Delete</button>}
              <button type="button" onClick={() => void save()} className={primary}>Save</button>
            </>
          }>
            <div className="grid gap-2 md:grid-cols-2">
              <Field label="Name"><input value={current.name ?? ""} maxLength={80} onChange={set("name")} className={input} /></Field>
              <label className="flex items-center gap-2 self-end text-xs text-muted">
                <input type="checkbox" checked={current.isActive ?? true} onChange={(e) => setCurrent({ ...current, isActive: e.target.checked })} className="h-4 w-4 accent-[var(--color-accent)]" />
                In use
              </label>
              <Field label="Description" className="md:col-span-2"><textarea value={current.description ?? ""} rows={2} onChange={set("description")} className={area} /></Field>
              <Field label="Entry rules"><textarea value={current.entryRules ?? ""} rows={4} onChange={set("entryRules")} className={area} /></Field>
              <Field label="Exit rules"><textarea value={current.exitRules ?? ""} rows={4} onChange={set("exitRules")} className={area} /></Field>
              <Field label="Risk rules"><textarea value={current.riskRules ?? ""} rows={3} onChange={set("riskRules")} className={area} /></Field>
              <div className="flex flex-col gap-2">
                <Field label="Instruments (comma separated)">
                  <input value={(current.instruments ?? []).join(", ")} onChange={(e) => setCurrent({ ...current, instruments: list(e.target.value.toUpperCase()) })} className={input} />
                </Field>
                <Field label="Timeframes (comma separated)">
                  <input value={(current.timeframes ?? []).join(", ")} onChange={(e) => setCurrent({ ...current, timeframes: list(e.target.value) })} className={input} />
                </Field>
                <div className="flex flex-wrap gap-2 text-xs text-muted">
                  {SESSIONS.slice(0, 4).map((s) => (
                    <label key={s.id} className="flex items-center gap-1">
                      <input type="checkbox" checked={(current.sessions ?? []).includes(s.id)} className="accent-[var(--color-accent)]"
                             onChange={(e) => setCurrent({ ...current, sessions: e.target.checked ? [...(current.sessions ?? []), s.id] : (current.sessions ?? []).filter((x) => x !== s.id) })} />
                      {s.label}
                    </label>
                  ))}
                </div>
              </div>
            </div>
            {state && <p className={clsx("text-xs", state.ok ? "text-muted" : "text-danger")}>{state.text}</p>}
          </Section>

          {current.id && (
            <Section title="Setups">
              <ul className="flex flex-wrap gap-1.5">
                {labels.setups.filter((s) => s.strategyId === current.id).map((s) => (
                  <li key={s.id} className="flex items-center gap-1 rounded-full border border-line py-0.5 pl-2.5 pr-1 text-xs">
                    {s.name}
                    <button type="button" aria-label={`Delete ${s.name}`} onClick={() => void deleteSetup(s.id).then(() => labels.reload())} className="text-muted hover:text-danger">
                      <MdDeleteOutline size={14} />
                    </button>
                  </li>
                ))}
              </ul>
              <div className="flex gap-2">
                <input aria-label="New setup" value={newSetup} maxLength={80} onChange={(e) => setNewSetup(e.target.value)} placeholder="e.g. Liquidity sweep" className={clsx(input, "max-w-xs")} />
                <button type="button" disabled={!newSetup.trim()} onClick={() => void saveSetup({ name: newSetup.trim(), strategyId: current.id! }).then(() => { setNewSetup(""); labels.reload(); }, (e) => setState({ ok: false, text: errorMessage(e) }))} className={button}>
                  Add setup
                </button>
              </div>
            </Section>
          )}

          {p && (
            <Section title="Performance">
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-6">
                <Metric label="Trades" value={String(p.totalTrades)} />
                <Metric label="Win rate" value={p.winRate === null ? "–" : `${p.winRate.toFixed(1)}%`} />
                <Metric label="Net P/L" value={money(p.netProfit, true)} className={pnlClass(p.netProfit)} />
                <Metric label="Profit factor" value={p.profitFactor === null ? "–" : p.profitFactor.toFixed(2)} />
                <Metric label="Average R" value={p.averageRMultiple === null ? "–" : `${p.averageRMultiple.toFixed(2)}R`} />
                <Metric label="Max drawdown" value={money(p.maxDrawdown)} />
                <Metric label="Execution rating" value={p.averageExecutionRating === null ? "–" : p.averageExecutionRating.toFixed(1)} />
                <Metric label="Followed the plan" value={p.followedPlanRate === null ? "–" : `${p.followedPlanRate.toFixed(0)}% of reviewed`} />
              </div>
              <div className="grid gap-3 md:grid-cols-2">
                <div><h4 className="mb-1 text-xs text-muted">By instrument</h4><BreakdownTable rows={p.byInstrument} by="instrument" /></div>
                <div><h4 className="mb-1 text-xs text-muted">By session</h4><BreakdownTable rows={p.bySession} by="session" /></div>
              </div>
              {p.commonMistakes.length > 0 && (
                <p className="text-xs text-muted">Most common mistakes: {p.commonMistakes.map((m) => `${m.mistake} (${m.count})`).join(", ")}</p>
              )}
            </Section>
          )}
        </div>
      )}
    </div>
  );
}
