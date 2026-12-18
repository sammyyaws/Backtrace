"use client";

import clsx from "clsx";
import { useEffect, useState } from "react";
import { deleteMarketSession, getMarketSession, listMarketSessions, listTrades, saveMarketSession, type JournalTrade, type MarketSession } from "@/lib/api/journal";
import { errorMessage } from "@/lib/backtesting/useTrading";
import { money, pnlClass, utc } from "@/components/backtesting/format";
import { Metric } from "./Dashboard";
import { area, button, Field, input, primary, Section, SESSIONS } from "./ui";

const today = () => new Date().toISOString().slice(0, 10);

/** Trading sessions (journal spec 11.2): trades of a day grouped as Asian, London, ... with notes. */
export default function SessionsView() {
  const [all, setAll] = useState<MarketSession[] | null>(null);
  const [current, setCurrent] = useState<Partial<MarketSession> | null>(null);
  const [dayTrades, setDayTrades] = useState<JournalTrade[]>([]);
  const [state, setState] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    listMarketSessions().then(setAll).catch((e) => setState({ ok: false, text: errorMessage(e) }));
  }, []);
  const date = current?.date;
  useEffect(() => {
    if (!date) return;
    let live = true;
    const from = Date.parse(`${date}T00:00:00Z`) / 1000;
    listTrades({ from, to: from + 86_399 }, { pageSize: 200 }).then((r) => live && setDayTrades(r.results)).catch(() => undefined);
    return () => {
      live = false;
    };
  }, [date]);

  if (!all) return <p className="text-sm text-muted">{state?.text ?? "Loading…"}</p>;
  const set = (k: keyof MarketSession) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => setCurrent({ ...current, [k]: e.target.value });
  const save = async () => {
    if (!current?.name?.trim()) return setState({ ok: false, text: "Give it a name." });
    try {
      const { performance: _p, ...body } = current;
      void _p;
      const saved = await getMarketSession((await saveMarketSession({ ...body, startTime: body.startTime || null, endTime: body.endTime || null })).id);
      setCurrent(saved);
      setAll([saved, ...all.filter((s) => s.id !== saved.id)]);
      setState({ ok: true, text: "Saved." });
    } catch (e) {
      setState({ ok: false, text: errorMessage(e) });
    }
  };
  const toggle = (id: string) => {
    const ids = current?.tradeIds ?? [];
    setCurrent({ ...current, tradeIds: ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id] });
  };
  const p = current?.performance;

  return (
    <div className="flex flex-col gap-3 lg:flex-row">
      <aside className="flex shrink-0 flex-col gap-1 lg:w-56">
        <button type="button" onClick={() => { setCurrent({ date: today(), name: "London", type: "london", tradeIds: [] }); setState(null); }} className={button}>New session</button>
        {all.map((s) => (
          <button key={s.id} type="button" onClick={() => { void getMarketSession(s.id).then(setCurrent); setState(null); }}
                  className={clsx("rounded px-2 py-1 text-left text-sm", current?.id === s.id ? "bg-hover text-fg" : "text-muted hover:bg-hover")}>
            {s.date} · {s.name} <span className="text-[11px]">({s.tradeIds.length})</span>
          </button>
        ))}
      </aside>
      {current && (
        <div className="flex min-w-0 flex-1 flex-col gap-3">
          <Section title="Session" actions={
            <>
              {current.id && <button type="button" onClick={() => { if (window.confirm("Delete this session? Its trades stay.")) void deleteMarketSession(current.id!).then(() => { setAll(all.filter((x) => x.id !== current.id)); setCurrent(null); }); }} className={clsx(button, "text-danger")}>Delete</button>}
              <button type="button" onClick={() => void save()} className={primary}>Save</button>
            </>
          }>
            <div className="grid grid-cols-2 gap-2 md:grid-cols-5">
              <Field label="Date"><input type="date" value={current.date ?? ""} onChange={set("date")} className={input} /></Field>
              <Field label="Name"><input value={current.name ?? ""} maxLength={80} onChange={set("name")} className={input} /></Field>
              <Field label="Type">
                <select value={current.type ?? "custom"} onChange={set("type")} className={input}>
                  {SESSIONS.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
                </select>
              </Field>
              <Field label="Start (UTC)"><input type="time" value={current.startTime ?? ""} onChange={set("startTime")} className={input} /></Field>
              <Field label="End (UTC)"><input type="time" value={current.endTime ?? ""} onChange={set("endTime")} className={input} /></Field>
              <Field label="Market conditions" className="col-span-2 md:col-span-5"><textarea value={current.marketConditions ?? ""} rows={2} onChange={set("marketConditions")} className={area} /></Field>
              <Field label="Notes" className="col-span-2 md:col-span-5"><textarea value={current.notes ?? ""} rows={3} onChange={set("notes")} className={area} /></Field>
            </div>
            {state && <p className={clsx("text-xs", state.ok ? "text-muted" : "text-danger")}>{state.text}</p>}
          </Section>
          <Section title="Trades in this session">
            {dayTrades.length === 0 ? <p className="text-xs text-muted">No trades on {current.date}.</p> : (
              <ul className="flex flex-col gap-0.5 text-xs tabular-nums">
                {dayTrades.map((t) => (
                  <li key={t.id}>
                    <label className="flex items-center gap-2">
                      <input type="checkbox" checked={(current.tradeIds ?? []).includes(t.id)} onChange={() => toggle(t.id)} className="accent-[var(--color-accent)]" />
                      <span className="w-32">{utc(t.entryTime)}</span>
                      <span className="w-20 font-medium text-fg">{t.symbol}</span>
                      <span className="w-12">{t.direction}</span>
                      <span className={pnlClass(t.netPnl)}>{t.netPnl === null ? "open" : money(t.netPnl, true)}</span>
                    </label>
                  </li>
                ))}
              </ul>
            )}
            <p className="text-[11px] text-muted">Tick the trades that belong to this session, then save.</p>
          </Section>
          {p && p.totalTrades > 0 && (
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              <Metric label="Net P/L" value={money(p.netProfit, true)} className={pnlClass(p.netProfit)} />
              <Metric label="Trades" value={String(p.totalTrades)} />
              <Metric label="Win rate" value={p.winRate === null ? "–" : `${p.winRate.toFixed(1)}%`} />
              <Metric label="Execution rating" value={p.averageExecutionRating === null ? "–" : p.averageExecutionRating.toFixed(1)} />
            </div>
          )}
        </div>
      )}
    </div>
  );
}
