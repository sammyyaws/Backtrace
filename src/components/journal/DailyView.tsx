"use client";

import clsx from "clsx";
import { useEffect, useState } from "react";
import { deleteDaily, listDaily, listNotes, saveDaily, type DailyJournal, type Note } from "@/lib/api/journal";
import { errorMessage } from "@/lib/backtesting/useTrading";
import { Notes, NOTE_CATEGORIES } from "./TradeJournal";
import TradeTable from "./TradeTable";
import { area, button, Field, input, primary, Section, YesNo } from "./ui";

const today = () => new Date().toISOString().slice(0, 10);

const PLAN: [keyof DailyJournal, string][] = [
  ["marketOutlook", "Market outlook"],
  ["preMarketAnalysis", "Pre-market analysis"],
  ["objectives", "Trading objectives"],
  ["plannedSetups", "Planned setups"],
  ["rules", "Today's rules"],
  ["observations", "Observations during the day"],
];
const REVIEW: [keyof DailyJournal, string][] = [
  ["didWell", "What did I do well?"],
  ["mistakes", "What mistakes did I make?"],
  ["emotions", "What emotions affected me?"],
  ["lessons", "What did I learn?"],
  ["improveTomorrow", "What should I improve tomorrow?"],
];

/** Daily journal (spec 11.1, 11.3): the plan before the session, the review after, the day's trades and notes. */
export default function DailyView() {
  const [days, setDays] = useState<DailyJournal[] | null>(null);
  const [current, setCurrent] = useState<Partial<DailyJournal> | null>(null);
  const [notes, setNotes] = useState<Note[]>([]);
  const [state, setState] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    let live = true;
    listDaily().then((d) => {
      if (!live) return;
      setDays(d);
      setCurrent(d.find((x) => x.date === today()) ?? { date: today(), plannedInstruments: [] });
    }).catch((e) => live && setState({ ok: false, text: errorMessage(e) }));
    return () => {
      live = false;
    };
  }, []);
  const currentId = current?.id;
  useEffect(() => {
    let live = true;
    if (currentId) listNotes({ daily: currentId }).then((n) => live && setNotes(n)).catch(() => undefined);
    return () => {
      live = false;
    };
  }, [currentId]);

  if (!days || !current) return <p className="text-sm text-muted">{state?.text ?? "Loading…"}</p>;
  const set = (k: keyof DailyJournal) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setCurrent({ ...current, [k]: e.target.value });

  const save = async () => {
    try {
      const saved = await saveDaily({ ...current, maxDailyRisk: current.maxDailyRisk === undefined || (current.maxDailyRisk as unknown) === "" ? null : Number(current.maxDailyRisk) });
      setCurrent(saved);
      setDays([saved, ...days.filter((d) => d.id !== saved.id)].sort((a, b) => b.date.localeCompare(a.date)));
      setState({ ok: true, text: "Saved." });
    } catch (e) {
      setState({ ok: false, text: errorMessage(e) });
    }
  };
  const remove = async () => {
    if (!current.id || !window.confirm(`Delete the journal for ${current.date}?`)) return;
    await deleteDaily(current.id);
    setDays(days.filter((d) => d.id !== current.id));
    setCurrent({ date: today(), plannedInstruments: [] });
  };
  const from = current.date ? Date.parse(`${current.date}T00:00:00Z`) / 1000 : undefined;

  return (
    <div className="flex flex-col gap-3 lg:flex-row">
      <aside className="flex shrink-0 flex-col gap-1 lg:w-48">
        <button type="button" onClick={() => { setCurrent({ date: today(), plannedInstruments: [] }); setState(null); }} className={button}>New day</button>
        {days.map((d) => (
          <button key={d.id} type="button" onClick={() => { setCurrent(d); setState(null); }}
                  className={clsx("rounded px-2 py-1 text-left text-sm", current.id === d.id ? "bg-hover text-fg" : "text-muted hover:bg-hover")}>
            {d.date}
          </button>
        ))}
      </aside>
      <div className="flex min-w-0 flex-1 flex-col gap-3">
        <Section title="Plan" actions={
          <>
            {current.id && <button type="button" onClick={() => void remove()} className={clsx(button, "text-danger")}>Delete</button>}
            <button type="button" onClick={() => void save()} className={primary}>Save</button>
          </>
        }>
          <div className="grid gap-2 md:grid-cols-3">
            <Field label="Date"><input type="date" value={current.date ?? ""} onChange={set("date")} className={input} /></Field>
            <Field label="Planned instruments (comma separated)">
              <input value={(current.plannedInstruments ?? []).join(", ")} className={input}
                     onChange={(e) => setCurrent({ ...current, plannedInstruments: e.target.value.split(",").map((x) => x.trim().toUpperCase()).filter(Boolean) })} />
            </Field>
            <Field label="Maximum daily risk ($)">
              <input inputMode="decimal" value={current.maxDailyRisk ?? ""} onChange={set("maxDailyRisk")} className={input} />
            </Field>
          </div>
          <div className="grid gap-2 md:grid-cols-2">
            {PLAN.map(([k, label]) => (
              <Field key={k} label={label}><textarea value={(current[k] as string) ?? ""} rows={3} onChange={set(k)} className={area} /></Field>
            ))}
          </div>
        </Section>
        <Section title="End of day review">
          <YesNo label="Did I follow my trading plan?" value={current.followedPlan ?? null} onChange={(v) => setCurrent({ ...current, followedPlan: v })} />
          <YesNo label="Did I respect my risk limits?" value={current.respectedRisk ?? null} onChange={(v) => setCurrent({ ...current, respectedRisk: v })} />
          <div className="grid gap-2 md:grid-cols-2">
            {REVIEW.map(([k, label]) => (
              <Field key={k} label={label}><textarea value={(current[k] as string) ?? ""} rows={2} onChange={set(k)} className={area} /></Field>
            ))}
          </div>
        </Section>
        {state && <p className={clsx("text-xs", state.ok ? "text-muted" : "text-danger")}>{state.text}</p>}
        {from && (
          <Section title="Trades that day">
            <TradeTable filters={{ from, to: from + 86_399 }} compact />
          </Section>
        )}
        {current.id ? (
          <Section title="Notes for the day">
            <Notes notes={notes} context={{ dailyId: current.id }} categories={NOTE_CATEGORIES} onChange={setNotes} />
          </Section>
        ) : (
          <p className="text-xs text-muted">Save the day to add notes to it.</p>
        )}
      </div>
    </div>
  );
}
