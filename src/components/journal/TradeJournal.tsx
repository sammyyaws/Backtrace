"use client";

import clsx from "clsx";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { MdDeleteOutline, MdEdit } from "react-icons/md";
import {
  addEmotion,
  addExecution,
  addMistake,
  closeTrade,
  createNote,
  deleteEmotion,
  deleteExecution,
  deleteMistake,
  deleteNote,
  getAudit,
  getTrade,
  saveReview,
  saveSetup,
  updateNote,
  updateTrade,
  type Note,
  type NoteCategory,
  type Phase,
  type Review,
  type Severity,
  type TradeDetail,
} from "@/lib/api/journal";
import { errorMessage } from "@/lib/backtesting/useTrading";
import { duration, money, pnlClass, utc } from "@/components/backtesting/format";
import Screenshots from "./Screenshots";
import { area, button, Field, input, Markdown, MarkdownEditor, primary, Section, SESSIONS, sessionLabel, Stars, YesNo } from "./ui";
import { useJournalLabels } from "./useJournalLabels";

export const NOTE_CATEGORIES: { id: NoteCategory; label: string }[] = [
  { id: "pre_trade", label: "Pre-trade analysis" },
  { id: "entry", label: "Entry rationale" },
  { id: "observation", label: "Market observation" },
  { id: "management", label: "Trade management" },
  { id: "exit", label: "Exit rationale" },
  { id: "review", label: "Post-trade review" },
  { id: "lesson", label: "Lessons learned" },
  { id: "general", label: "General" },
];
export const noteCategoryLabel = (c: string) =>
  [...NOTE_CATEGORIES, ...SESSION_NOTE_CATEGORIES].find((x) => x.id === c)?.label ?? c;
export const SESSION_NOTE_CATEGORIES: { id: NoteCategory; label: string }[] = [
  { id: "observation", label: "Market observation" },
  { id: "strategy", label: "Strategy observation" },
  { id: "structure", label: "Market structure" },
  { id: "levels", label: "Important levels" },
  { id: "strength", label: "Strategy strength" },
  { id: "weakness", label: "Strategy weakness" },
  { id: "lesson", label: "Lesson" },
  { id: "general", label: "General" },
];
const PHASES: { id: Phase; label: string }[] = [
  { id: "before", label: "Before" },
  { id: "during", label: "During" },
  { id: "after", label: "After" },
];
const SEVERITIES: Severity[] = ["minor", "moderate", "major", "critical"];
const MISTAKE_GROUPS: Record<string, string> = {
  entry: "Entry", risk: "Risk management", management: "Trade management", psychology: "Psychology", strategy: "Strategy", "": "Your own",
};

function num(n: number | null | undefined, digits = 5) {
  return n === null || n === undefined ? "–" : String(Number(n.toFixed(digits)));
}

/** Everything about one journal trade. */
export default function TradeJournal({ tradeId, onChanged }: { tradeId: string; onChanged?: () => void }) {
  const [t, setT] = useState<TradeDetail | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setT(await getTrade(tradeId));
      setError(null);
    } catch (e) {
      setError(errorMessage(e));
    }
  }, [tradeId]);
  useEffect(() => {
    let live = true;
    getTrade(tradeId)
      .then((d) => live && setT(d))
      .catch((e) => live && setError(errorMessage(e)));
    return () => {
      live = false;
    };
  }, [tradeId]);

  if (!t) return <p className="text-sm text-muted">{error ?? "Loading…"}</p>;
  const changed = (next?: TradeDetail) => {
    if (next) setT(next);
    else void load();
    onChanged?.();
  };

  return (
    <div className="flex flex-col gap-3">
      <Facts t={t} />
      {error && <p className="text-xs text-danger">{error}</p>}
      <Documentation t={t} onSaved={changed} />
      <Executions t={t} onChanged={changed} />
      <Section title="Notes">
        <Notes notes={t.notes} context={{ tradeId: t.id }} categories={NOTE_CATEGORIES} onChange={(notes) => setT({ ...t, notes })} />
      </Section>
      <Section title="Screenshots">
        <Screenshots shots={t.screenshots} onChange={(screenshots) => setT({ ...t, screenshots })}
                     meta={{ tradeId: t.id, backtestSessionId: t.backtestSessionId ?? undefined, instrumentId: t.instrumentId ?? undefined }} />
      </Section>
      <Emotions t={t} onChange={(emotions) => changed({ ...t, emotions })} />
      <Mistakes t={t} onChange={(mistakes) => changed({ ...t, mistakes })} />
      <ReviewForm t={t} onSaved={(review) => changed({ ...t, review, rating: review.score })} />
      <Audit tradeId={t.id} />
    </div>
  );
}

function Facts({ t }: { t: TradeDetail }) {
  const rows: [string, string, string?][] = [
    ["Entry", `${num(t.entryPrice)} · ${utc(t.entryTime)}`],
    ["Exit", t.exitPrice !== null ? `${num(t.exitPrice)} · ${utc(t.exitTime)}` : "–"],
    ["Size", `${num(t.quantity, 8)}${t.entries > 1 ? ` (${t.entries} entries)` : ""}`],
    ["Stop / target", `${num(t.stopLoss)} / ${num(t.takeProfit)}`],
    ["Risk", t.riskAmount !== null ? `${money(t.riskAmount)}${t.riskPercent !== null ? ` (${t.riskPercent.toFixed(2)}%)` : ""}` : "–"],
    ["Net P/L", t.netPnl !== null ? `${money(t.netPnl, true)}${t.currency !== "USD" ? ` ${t.currency}` : ""}` : "–", pnlClass(t.netPnl)],
    ["R", t.rMultiple !== null ? `${t.rMultiple.toFixed(2)}R` : "–", pnlClass(t.rMultiple)],
    ["Costs", money(t.totalCosts)],
    ["MFE / MAE", `${num(t.mfe)} / ${num(t.mae)}`],
    ["Held", duration(t.exitTime && t.entryTime ? t.exitTime - t.entryTime : null)],
  ];
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-base font-semibold text-fg">{t.symbol}</span>
        <span className={clsx("rounded px-1.5 text-xs font-medium", t.direction === "long" ? "bg-up text-on-accent" : "bg-down text-on-accent")}>{t.direction}</span>
        <span className="rounded border border-line px-1.5 text-xs text-muted">{t.status}</span>
        <span className="rounded border border-line px-1.5 text-xs uppercase text-muted">{t.source}</span>
        {t.pnlIsManual && <span className="text-[11px] text-muted">P/L typed in</span>}
        {t.source === "backtest" && t.backtestSessionId && (
          <Link href={`/chart?backtest=${encodeURIComponent(t.backtestSessionId)}`} className="ml-auto text-xs text-accent hover:underline">
            Open backtest session (trade #{t.backtestTrade})
          </Link>
        )}
      </div>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-xs sm:grid-cols-5">
        {rows.map(([k, v, cls]) => (
          <div key={k}>
            <dt className="text-muted">{k}</dt>
            <dd className={clsx("tabular-nums", cls ?? "text-fg")}>{v}</dd>
          </div>
        ))}
      </dl>
      {t.source === "backtest" && <p className="text-[11px] text-muted">Simulated trade from backtesting. Prices and results come from the session.</p>}
    </div>
  );
}

function Documentation({ t, onSaved }: { t: TradeDetail; onSaved: (t: TradeDetail) => void }) {
  const labels = useJournalLabels();
  const [f, setF] = useState(() => ({
    strategyId: t.strategyId ?? "", setupId: t.setupId ?? "", tradingSession: t.tradingSession, timeframe: t.timeframe,
    marketCondition: t.marketCondition, higherTimeframeBias: t.higherTimeframeBias, lowerTimeframeConfirmation: t.lowerTimeframeConfirmation,
    entryConfirmation: t.entryConfirmation, confluence: t.confluence, entryReason: t.entryReason, exitReason: t.exitReason, tags: t.tags.join(", "),
  }));  // prettier-ignore
  const [saving, setSaving] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });

  const newSetup = async () => {
    const name = window.prompt("Name of the new setup (e.g. Break and retest)")?.trim();
    if (!name) return;
    try {
      const s = await saveSetup({ name, strategyId: f.strategyId || null });
      labels.reload();
      setF({ ...f, setupId: s.id });
    } catch (e) {
      setNote({ ok: false, text: errorMessage(e) });
    }
  };
  const save = async () => {
    setSaving(true);
    setNote(null);
    try {
      const next = await updateTrade(t.id, {
        ...f, strategyId: f.strategyId || null, setupId: f.setupId || null,
        tags: f.tags.split(",").map((x) => x.trim()).filter(Boolean),
      });  // prettier-ignore
      onSaved(next);
      setNote({ ok: true, text: "Saved." });
    } catch (e) {
      setNote({ ok: false, text: errorMessage(e) });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Section title="Setup and reasoning" actions={<button type="button" disabled={saving} onClick={() => void save()} className={primary}>{saving ? "Saving…" : "Save"}</button>}>
      <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
        <Field label="Strategy">
          <select value={f.strategyId} onChange={set("strategyId")} className={input}>
            <option value="">None</option>
            {labels.strategies.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </Field>
        <Field label="Setup">
          <div className="flex gap-1">
            <select value={f.setupId} onChange={set("setupId")} className={input}>
              <option value="">None</option>
              {labels.setups.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
            <button type="button" title="New setup" onClick={() => void newSetup()} className={button}>+</button>
          </div>
        </Field>
        <Field label="Trading session">
          <select value={f.tradingSession} onChange={set("tradingSession")} className={input}>
            <option value="">–</option>
            {SESSIONS.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
          </select>
        </Field>
        <Field label="Timeframe">
          <input value={f.timeframe} maxLength={4} onChange={set("timeframe")} className={input} />
        </Field>
        <Field label="Market condition"><input value={f.marketCondition} maxLength={120} onChange={set("marketCondition")} placeholder="Trending, ranging…" className={input} /></Field>
        <Field label="Higher timeframe bias"><input value={f.higherTimeframeBias} maxLength={200} onChange={set("higherTimeframeBias")} className={input} /></Field>
        <Field label="Lower timeframe confirmation"><input value={f.lowerTimeframeConfirmation} maxLength={200} onChange={set("lowerTimeframeConfirmation")} className={input} /></Field>
        <Field label="Entry confirmation"><input value={f.entryConfirmation} maxLength={200} onChange={set("entryConfirmation")} className={input} /></Field>
        <Field label="Confluence" className="col-span-2"><textarea value={f.confluence} rows={2} onChange={set("confluence")} className={area} /></Field>
        <Field label="Tags (comma separated)" className="col-span-2"><input value={f.tags} onChange={set("tags")} className={input} /></Field>
        <Field label="Why I entered" className="col-span-2"><textarea value={f.entryReason} rows={3} onChange={set("entryReason")} className={area} /></Field>
        <Field label="Why I exited" className="col-span-2"><textarea value={f.exitReason} rows={3} onChange={set("exitReason")} className={area} /></Field>
      </div>
      {note && <p className={clsx("text-xs", note.ok ? "text-muted" : "text-danger")}>{note.text}</p>}
    </Section>
  );
}

function Executions({ t, onChanged }: { t: TradeDetail; onChanged: (t?: TradeDetail) => void }) {
  const fixed = t.source === "backtest";
  const [f, setF] = useState({ kind: "entry", price: "", quantity: "", commission: "", time: "" });
  const [error, setError] = useState<string | null>(null);
  const add = async () => {
    const time = f.time ? Math.floor(Date.parse(`${f.time}:00Z`) / 1000) : NaN;
    if (!(Number(f.price) > 0) || !(Number(f.quantity) > 0) || !Number.isFinite(time)) return setError("Price, size and a time are needed.");
    try {
      if (f.kind === "exit" && t.status === "open") await closeTrade(t.id, { price: Number(f.price), quantity: Number(f.quantity), time, commission: Number(f.commission) || 0 });
      else await addExecution(t.id, { kind: f.kind, price: Number(f.price), quantity: Number(f.quantity), commission: Number(f.commission) || 0, time });
      setF({ ...f, price: "", quantity: "", commission: "" });
      setError(null);
      onChanged();
    } catch (e) {
      setError(errorMessage(e));
    }
  };
  return (
    <Section title={fixed ? "Fills (from the backtest)" : "Entries and exits"}>
      <ul className="flex flex-col gap-0.5 text-xs tabular-nums">
        {t.executions.length === 0 && <li className="text-muted">{t.pnlIsManual ? "Result typed in; no fills recorded." : "No fills yet."}</li>}
        {t.executions.map((e, i) => (
          <li key={e.id ?? i} className="flex items-center gap-3">
            <span className="w-32">{utc(e.time)}</span>
            <span className="w-20">{e.kind.replace("_", " ")}</span>
            <span className="w-16">{num(e.quantity, 8)}</span>
            <span className="w-24">@ {num(e.price)}</span>
            {e.pnl ? <span className={pnlClass(e.pnl)}>{money(e.pnl, true)}</span> : null}
            {!fixed && e.id !== undefined && (
              <button type="button" aria-label="Delete fill" onClick={() => void deleteExecution(e.id!).then(() => onChanged(), (err) => setError(errorMessage(err)))}
                      className="ml-auto text-muted hover:text-danger"><MdDeleteOutline size={15} /></button>
            )}
          </li>
        ))}
      </ul>
      {!fixed && (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-6">
          <Field label="Kind">
            <select value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })} className={input}>
              <option value="entry">Entry</option>
              <option value="exit">Exit</option>
            </select>
          </Field>
          <Field label="Price"><input inputMode="decimal" value={f.price} onChange={(e) => setF({ ...f, price: e.target.value })} className={input} /></Field>
          <Field label="Size"><input inputMode="decimal" value={f.quantity} onChange={(e) => setF({ ...f, quantity: e.target.value })} className={input} /></Field>
          <Field label="Commission"><input inputMode="decimal" value={f.commission} onChange={(e) => setF({ ...f, commission: e.target.value })} className={input} /></Field>
          <Field label="Time (UTC)"><input type="datetime-local" value={f.time} onChange={(e) => setF({ ...f, time: e.target.value })} className={input} /></Field>
          <div className="flex items-end"><button type="button" onClick={() => void add()} className={primary}>Add</button></div>
        </div>
      )}
      {error && <p className="text-xs text-danger">{error}</p>}
    </Section>
  );
}

/** Notes (Markdown) of a trade, a backtest session, a day, or general. Editing saves by itself. */
export function Notes({ notes, context, categories, onChange, replayTime, onJump }: {
  notes: Note[];
  context: Partial<Pick<Note, "tradeId" | "dailyId" | "backtestSessionId" | "strategyId" | "instrumentId">>;
  categories: { id: NoteCategory; label: string }[];
  onChange: (notes: Note[]) => void;
  /** Backtest session notes: the replay clock to stamp a new note with. */
  replayTime?: number | null;
  onJump?: (t: number) => void;
}) {
  const [category, setCategory] = useState<NoteCategory>(categories[0].id);
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [editing, setEditing] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const add = async () => {
    if (!content.trim()) return;
    try {
      const n = await createNote({ ...context, category, title, content, replayTime: replayTime ?? null });
      onChange([...notes, n].sort((a, b) => (a.replayTime ?? 0) - (b.replayTime ?? 0)));
      setTitle("");
      setContent("");
      setError(null);
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  return (
    <div className="flex flex-col gap-2">
      {notes.map((n) =>
        editing === n.id ? (
          <NoteEditor key={n.id} note={n} onSaved={(saved) => onChange(notes.map((x) => (x.id === saved.id ? saved : x)))} onDone={() => setEditing(null)} />
        ) : (
          <article key={n.id} className="rounded border border-line p-2">
            <header className="mb-1 flex flex-wrap items-center gap-2 text-[11px] text-muted">
              <span className="rounded bg-sunken px-1.5">{noteCategoryLabel(n.category)}</span>
              {n.replayTime !== null && (
                <button type="button" disabled={!onJump} onClick={() => onJump?.(n.replayTime!)} className="tabular-nums hover:text-accent" title={onJump ? "Go to this time" : undefined}>
                  {utc(n.replayTime)} UTC
                </button>
              )}
              {n.title && <span className="font-medium text-fg">{n.title}</span>}
              <span className="ml-auto flex gap-1">
                <button type="button" aria-label="Edit note" onClick={() => setEditing(n.id)} className="hover:text-fg"><MdEdit size={14} /></button>
                <button type="button" aria-label="Delete note" onClick={() => {
                  if (!window.confirm("Delete this note?")) return;
                  void deleteNote(n.id).then(() => onChange(notes.filter((x) => x.id !== n.id)), (e) => setError(errorMessage(e)));
                }} className="hover:text-danger"><MdDeleteOutline size={14} /></button>
              </span>
            </header>
            <Markdown text={n.content} />
          </article>
        ),
      )}
      <div className="flex flex-col gap-1.5 rounded border border-dashed border-line p-2">
        <div className="flex gap-2">
          <select aria-label="Note category" value={category} onChange={(e) => setCategory(e.target.value as NoteCategory)} className={clsx(input, "w-44")}>
            {categories.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
          </select>
          <input aria-label="Note title" value={title} maxLength={160} onChange={(e) => setTitle(e.target.value)} placeholder="Title (optional)" className={input} />
        </div>
        <MarkdownEditor label="New note" value={content} onChange={setContent} rows={3} placeholder={replayTime ? `Note at ${utc(replayTime)} UTC…` : "Write a note…"} />
        <div className="flex items-center gap-2">
          <button type="button" disabled={!content.trim()} onClick={() => void add()} className={primary}>Add note</button>
          {error && <span className="text-xs text-danger">{error}</span>}
        </div>
      </div>
    </div>
  );
}

function NoteEditor({ note, onSaved, onDone }: { note: Note; onSaved: (n: Note) => void; onDone: () => void }) {
  const [content, setContent] = useState(note.content);
  const [title, setTitle] = useState(note.title);
  const [state, setState] = useState<"saved" | "saving" | "error">("saved");
  // Autosave a moment after typing stops.
  useEffect(() => {
    if (content === note.content && title === note.title) return;
    const timer = setTimeout(() => {
      if (!content.trim()) return;
      setState("saving");
      updateNote(note.id, { content, title })
        .then((n) => {
          onSaved(n);
          setState("saved");
        })
        .catch(() => setState("error"));
    }, 800);
    return () => clearTimeout(timer);
  }, [content, title, note, onSaved]);
  return (
    <div className="flex flex-col gap-1.5 rounded border border-accent p-2">
      <input aria-label="Note title" value={title} maxLength={160} onChange={(e) => setTitle(e.target.value)} placeholder="Title" className={input} />
      <MarkdownEditor label="Edit note" value={content} onChange={setContent} rows={4} />
      <div className="flex items-center gap-2 text-[11px] text-muted">
        <span>{state === "saving" ? "Saving…" : state === "error" ? "Couldn't save" : "Saved"}</span>
        <button type="button" onClick={onDone} className={clsx(button, "ml-auto")}>Done</button>
      </div>
    </div>
  );
}

function Emotions({ t, onChange }: { t: TradeDetail; onChange: (e: TradeDetail["emotions"]) => void }) {
  const { emotions } = useJournalLabels();
  const [f, setF] = useState({ name: "", phase: "before" as Phase, intensity: 3, description: "", managed: null as boolean | null });
  const [error, setError] = useState<string | null>(null);
  const add = async () => {
    if (!f.name) return setError("Pick an emotion.");
    try {
      onChange([...t.emotions, await addEmotion(t.id, f)]);
      setF({ ...f, description: "", managed: null });
      setError(null);
    } catch (e) {
      setError(errorMessage(e));
    }
  };
  return (
    <Section title="Emotions">
      <ul className="flex flex-col gap-1 text-xs">
        {t.emotions.map((e) => (
          <li key={e.id} className="flex items-start gap-2">
            <span className="w-14 shrink-0 text-muted capitalize">{e.phase}</span>
            <span className="font-medium text-fg">{e.name}</span>
            <span className="text-muted">{"●".repeat(e.intensity)}{"○".repeat(5 - e.intensity)}</span>
            {e.managed !== null && <span className="text-muted">{e.managed ? "handled" : "not handled"}</span>}
            <span className="min-w-0 flex-1 text-fg-soft">{e.description}</span>
            <button type="button" aria-label={`Remove ${e.name}`} onClick={() => void deleteEmotion(e.id).then(() => onChange(t.emotions.filter((x) => x.id !== e.id)))}
                    className="text-muted hover:text-danger"><MdDeleteOutline size={15} /></button>
          </li>
        ))}
      </ul>
      <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
        <Field label="Emotion">
          <select value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} className={input}>
            <option value="">Pick…</option>
            {emotions.map((e) => <option key={e.id} value={e.name}>{e.name}</option>)}
          </select>
        </Field>
        <Field label="When">
          <select value={f.phase} onChange={(e) => setF({ ...f, phase: e.target.value as Phase })} className={input}>
            {PHASES.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
          </select>
        </Field>
        <Field label={`Intensity: ${["", "very low", "low", "moderate", "high", "very high"][f.intensity]}`}>
          <input type="range" min={1} max={5} value={f.intensity} onChange={(e) => setF({ ...f, intensity: Number(e.target.value) })} className="h-8 accent-[var(--color-accent)]" />
        </Field>
        <div className="flex items-end md:col-span-4"><YesNo label="Handled it well?" value={f.managed} onChange={(managed) => setF({ ...f, managed })} /></div>
        <Field label="Why, what triggered it, how it changed the decision" className="col-span-2 md:col-span-3">
          <input value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} className={input} />
        </Field>
        <div className="flex items-end"><button type="button" onClick={() => void add()} className={primary}>Add emotion</button></div>
      </div>
      {error && <p className="text-xs text-danger">{error}</p>}
    </Section>
  );
}

function Mistakes({ t, onChange }: { t: TradeDetail; onChange: (m: TradeDetail["mistakes"]) => void }) {
  const { mistakes } = useJournalLabels();
  const [f, setF] = useState({ categoryId: "", severity: "moderate" as Severity, description: "", lesson: "" });
  const [error, setError] = useState<string | null>(null);
  const groups = Object.entries(MISTAKE_GROUPS).map(([g, label]) => ({ label, items: mistakes.filter((m) => (m.group ?? "") === g) })).filter((g) => g.items.length);
  const add = async () => {
    if (!f.categoryId) return setError("Pick a mistake.");
    try {
      onChange([...t.mistakes, await addMistake(t.id, f)]);
      setF({ ...f, description: "", lesson: "" });
      setError(null);
    } catch (e) {
      setError(errorMessage(e));
    }
  };
  return (
    <Section title="Mistakes and rule breaks">
      <ul className="flex flex-col gap-1 text-xs">
        {t.mistakes.map((m) => (
          <li key={m.id} className="flex items-start gap-2">
            <span className={clsx("w-16 shrink-0 capitalize", m.severity === "critical" || m.severity === "major" ? "text-danger" : "text-muted")}>{m.severity}</span>
            <span className="font-medium text-fg">{m.category}</span>
            <span className="min-w-0 flex-1 text-fg-soft">{m.description}{m.lesson ? ` — Lesson: ${m.lesson}` : ""}</span>
            <button type="button" aria-label={`Remove ${m.category}`} onClick={() => void deleteMistake(m.id).then(() => onChange(t.mistakes.filter((x) => x.id !== m.id)))}
                    className="text-muted hover:text-danger"><MdDeleteOutline size={15} /></button>
          </li>
        ))}
      </ul>
      <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
        <Field label="Mistake" className="col-span-2">
          <select value={f.categoryId} onChange={(e) => setF({ ...f, categoryId: e.target.value })} className={input}>
            <option value="">Pick…</option>
            {groups.map((g) => (
              <optgroup key={g.label} label={g.label}>
                {g.items.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
              </optgroup>
            ))}
          </select>
        </Field>
        <Field label="Severity">
          <select value={f.severity} onChange={(e) => setF({ ...f, severity: e.target.value as Severity })} className={input}>
            {SEVERITIES.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        </Field>
        <div />
        <Field label="What happened" className="col-span-2"><input value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} className={input} /></Field>
        <Field label="Lesson"><input value={f.lesson} onChange={(e) => setF({ ...f, lesson: e.target.value })} className={input} /></Field>
        <div className="flex items-end"><button type="button" onClick={() => void add()} className={primary}>Add mistake</button></div>
      </div>
      {error && <p className="text-xs text-danger">{error}</p>}
    </Section>
  );
}

const QUESTIONS: [keyof Review, string][] = [
  ["whatHappened", "What happened?"],
  ["whyEntered", "Why did I enter?"],
  ["wentWell", "What did I do correctly?"],
  ["wentWrong", "What mistakes did I make?"],
  ["improvements", "What could I have done differently?"],
  ["lessons", "What did I learn?"],
];
const RATINGS: [keyof Review, string][] = [
  ["setupRating", "Setup quality"],
  ["entryRating", "Entry"],
  ["riskRating", "Risk management"],
  ["managementRating", "Trade management"],
  ["exitRating", "Exit"],
  ["adherenceRating", "Followed strategy"],
  ["overallRating", "Overall"],
];

function ReviewForm({ t, onSaved }: { t: TradeDetail; onSaved: (r: Review) => void }) {
  const [r, setR] = useState<Partial<Review>>(t.review ?? {});
  const [state, setState] = useState<{ ok: boolean; text: string } | null>(null);
  const save = async () => {
    try {
      const saved = await saveReview(t.id, r);
      setR(saved);
      onSaved(saved);
      setState({ ok: true, text: "Review saved." });
    } catch (e) {
      setState({ ok: false, text: errorMessage(e) });
    }
  };
  return (
    <Section title="Review" actions={<button type="button" onClick={() => void save()} className={primary}>Save review</button>}>
      <p className="text-[11px] text-muted">Rate how well you executed, not whether it made money: a losing trade can be well executed.</p>
      <div className="grid gap-1 md:grid-cols-2">
        {RATINGS.map(([k, label]) => (
          <Stars key={k} label={label} value={(r[k] as number | null) ?? null} onChange={(v) => setR({ ...r, [k]: v })} />
        ))}
      </div>
      <YesNo label="Did I follow my plan?" value={r.followedPlan ?? null} onChange={(v) => setR({ ...r, followedPlan: v })} />
      <YesNo label="Would I take it again?" value={r.takeAgain ?? null} onChange={(v) => setR({ ...r, takeAgain: v })} />
      <div className="grid gap-2 md:grid-cols-2">
        {QUESTIONS.map(([k, label]) => (
          <Field key={k} label={label}>
            <textarea value={(r[k] as string) ?? ""} rows={2} onChange={(e) => setR({ ...r, [k]: e.target.value })} className={area} />
          </Field>
        ))}
      </div>
      {state && <p className={clsx("text-xs", state.ok ? "text-muted" : "text-danger")}>{state.text}</p>}
    </Section>
  );
}

function Audit({ tradeId }: { tradeId: string }) {
  const [rows, setRows] = useState<Awaited<ReturnType<typeof getAudit>> | null>(null);
  if (!rows) {
    return (
      <button type="button" onClick={() => void getAudit(tradeId).then(setRows)} className={clsx(button, "self-start")}>
        Show change history
      </button>
    );
  }
  return (
    <Section title="Change history">
      {rows.length === 0 ? (
        <p className="text-xs text-muted">No changes to prices, size or results.</p>
      ) : (
        <ul className="flex flex-col gap-1 text-xs">
          {rows.map((a, i) => (
            <li key={i}>
              <span className="text-muted">{new Date(a.at).toISOString().slice(0, 16).replace("T", " ")} UTC</span>{" "}
              {Object.entries(a.changes).map(([k, [from, to]]) => `${k}: ${from ?? "–"} → ${to ?? "–"}`).join("; ")}
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}

export { sessionLabel };
