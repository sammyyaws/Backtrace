"use client";

import { useEffect, useState } from "react";
import { listNotes, type Note } from "@/lib/api/journal";
import { errorMessage } from "@/lib/backtesting/useTrading";
import { Markdown, input } from "./ui";
import { noteCategoryLabel, Notes } from "./TradeJournal";
import { useJournalLabels } from "./useJournalLabels";

const GENERAL: { id: Note["category"]; label: string }[] = [
  { id: "observation", label: "Market analysis" },
  { id: "review", label: "Weekly review" },
  { id: "strategy", label: "Strategy research" },
  { id: "structure", label: "Market structure" },
  { id: "levels", label: "Economic events / levels" },
  { id: "lesson", label: "Trading lesson" },
  { id: "general", label: "General" },
];

/** General notes (spec 6.4) and a search across every note. */
export default function NotesView() {
  const labels = useJournalLabels();
  const [general, setGeneral] = useState<Note[] | null>(null);
  const [q, setQ] = useState("");
  const [found, setFound] = useState<Note[] | null>(null);
  const [strategy, setStrategy] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    listNotes({ general: "1" }).then(setGeneral).catch((e) => setError(errorMessage(e)));
  }, []);
  useEffect(() => {
    if (!q.trim() && !strategy) return;
    let live = true;
    const timer = setTimeout(() => {
      listNotes({ q: q.trim() || undefined, strategy: strategy || undefined }).then((n) => live && setFound(n)).catch(() => undefined);
    }, 300);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [q, strategy]);

  if (!general) return <p className="text-sm text-muted">{error ?? "Loading…"}</p>;
  const searching = !!q.trim() || !!strategy;
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap gap-2">
        <input aria-label="Search notes" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search every note…" className={`${input} max-w-sm`} />
        <select aria-label="Strategy" value={strategy} onChange={(e) => setStrategy(e.target.value)} className={`${input} w-48`}>
          <option value="">Any strategy</option>
          {labels.strategies.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
      </div>
      {searching ? (
        <div className="flex flex-col gap-2">
          {(found ?? []).length === 0 && <p className="text-sm text-muted">No notes match.</p>}
          {(found ?? []).map((n) => (
            <article key={n.id} className="rounded border border-line p-2">
              <header className="mb-1 flex gap-2 text-[11px] text-muted">
                <span className="rounded bg-sunken px-1.5">{noteCategoryLabel(n.category)}</span>
                <span>{n.tradeId ? "Trade note" : n.dailyId ? "Daily journal" : n.backtestSessionId ? "Backtest session" : "General"}</span>
                <span>{new Date(n.createdAt).toISOString().slice(0, 10)}</span>
                {n.title && <span className="font-medium text-fg">{n.title}</span>}
              </header>
              <Markdown text={n.content} />
            </article>
          ))}
        </div>
      ) : (
        <Notes notes={general} context={{}} categories={GENERAL} onChange={setGeneral} />
      )}
    </div>
  );
}
