"use client";

import clsx from "clsx";
import { useEffect, useState } from "react";
import { MdDeleteOutline } from "react-icons/md";
import {
  addEmotionCategory,
  addMistakeCategory,
  deleteEmotionCategory,
  deleteMistakeCategory,
  getEmotionStats,
  getMistakeStats,
  getOverview,
  getRiskStats,
  type EmotionRow,
  type Overview,
  type RiskStats,
  type TradeFilters,
} from "@/lib/api/journal";
import { errorMessage } from "@/lib/backtesting/useTrading";
import { money, pnlClass } from "@/components/backtesting/format";
import { Bars } from "./charts";
import { Metric } from "./Dashboard";
import { button, input, Section } from "./ui";
import { useJournalLabels } from "./useJournalLabels";

type MistakeStats = Awaited<ReturnType<typeof getMistakeStats>>;

/**
 * Emotions, mistakes and risk (spec 7.4, 8.4, 12.7, 12.8). Figures show how trades went when something
 * was recorded with them: an association, not proof that it caused the result.
 */
export default function PsychologyView({ filters }: { filters: TradeFilters }) {
  const [data, setData] = useState<{ emotions: EmotionRow[]; mistakes: MistakeStats; risk: RiskStats; all: Overview } | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    Promise.all([getEmotionStats(filters), getMistakeStats(filters), getRiskStats(filters), getOverview(filters)])
      .then(([emotions, mistakes, risk, all]) => live && setData({ emotions, mistakes, risk, all }))
      .catch((e) => live && setError(errorMessage(e)));
    return () => {
      live = false;
    };
  }, [filters]);

  if (error) return <p className="text-sm text-danger">{error}</p>;
  if (!data) return <p className="text-sm text-muted">Loading…</p>;
  const { emotions, mistakes, risk, all } = data;
  const head = "px-2 py-1 text-left font-normal text-muted";
  const cell = "px-2 py-1";

  return (
    <div className="flex flex-col gap-3">
      <p className="text-[11px] text-muted">
        These show how trades went when an emotion or mistake was recorded with them. They point at patterns worth looking at; they don&apos;t prove a cause.
      </p>
      <Section title="Emotions">
        {emotions.length === 0 ? <p className="text-xs text-muted">No emotions recorded on closed trades yet.</p> : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-xs tabular-nums">
              <thead><tr className="border-b border-line">{["Emotion", "When", "Times", "Avg intensity", "Win rate", "Net P/L", "Avg P/L"].map((h) => <th key={h} className={head}>{h}</th>)}</tr></thead>
              <tbody>
                {emotions.map((e) => (
                  <tr key={`${e.emotion}-${e.phase}`} className="border-b border-line/60">
                    <td className={clsx(cell, "font-medium text-fg")}>{e.emotion}</td>
                    <td className={cell}>{e.phase}</td>
                    <td className={cell}>{e.count}</td>
                    <td className={cell}>{e.averageIntensity.toFixed(1)}</td>
                    <td className={cell}>{e.winRate.toFixed(0)}% <span className="text-muted">(all: {all.winRate?.toFixed(0) ?? "–"}%)</span></td>
                    <td className={clsx(cell, pnlClass(e.netProfit))}>{money(e.netProfit, true)}</td>
                    <td className={clsx(cell, pnlClass(e.averagePnl))}>{money(e.averagePnl, true)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Section>

      <Section title="Mistakes">
        {mistakes.mistakes.length === 0 ? <p className="text-xs text-muted">No mistakes recorded on closed trades yet.</p> : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-xs tabular-nums">
                <thead><tr className="border-b border-line">{["Mistake", "Group", "Times", "Major / critical", "Win rate", "Net P/L", "Avg P/L"].map((h) => <th key={h} className={head}>{h}</th>)}</tr></thead>
                <tbody>
                  {mistakes.mistakes.map((m) => (
                    <tr key={m.mistake} className="border-b border-line/60">
                      <td className={clsx(cell, "font-medium text-fg")}>{m.mistake}</td>
                      <td className={cell}>{m.group || "own"}</td>
                      <td className={cell}>{m.count}</td>
                      <td className={cell}>{m.severe}</td>
                      <td className={cell}>{m.winRate.toFixed(0)}%</td>
                      <td className={clsx(cell, pnlClass(m.netProfit))}>{money(m.netProfit, true)}</td>
                      <td className={clsx(cell, pnlClass(m.averagePnl))}>{money(m.averagePnl, true)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="grid gap-3 md:grid-cols-2">
              <div>
                <h4 className="mb-1 text-xs text-muted">Mistakes per month</h4>
                <Bars data={mistakes.byMonth.map((m) => ({ label: m.month.slice(2), value: -m.count }))} height={90} format={(v) => `${-v} mistakes`} />
              </div>
              {mistakes.withoutMistakes && (
                <div className="grid grid-cols-2 gap-2 self-start">
                  <Metric label="Trades without mistakes: win rate" value={mistakes.withoutMistakes.winRate === null ? "–" : `${mistakes.withoutMistakes.winRate.toFixed(1)}%`} />
                  <Metric label="Their net P/L" value={money(mistakes.withoutMistakes.netProfit, true)} className={pnlClass(mistakes.withoutMistakes.netProfit)} />
                </div>
              )}
            </div>
          </>
        )}
      </Section>

      <Section title="Risk">
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <Metric label="Average risk" value={risk.averageRiskPercent === null ? "–" : `${risk.averageRiskPercent.toFixed(2)}%`} />
          <Metric label="Largest risk" value={risk.largestRiskPercent === null ? "–" : `${risk.largestRiskPercent.toFixed(2)}%`} />
          <Metric label="Risk consistency (spread)" value={risk.riskPercentSpread === null ? "–" : `±${risk.riskPercentSpread.toFixed(2)}%`} />
          <Metric label="Planned vs realized R" value={`${risk.averagePlannedRiskReward?.toFixed(2) ?? "–"} / ${risk.averageRealizedR?.toFixed(2) ?? "–"}`} />
          <Metric label="Losses beyond 1R" value={String(risk.lossesBeyondOneR)} className={risk.lossesBeyondOneR ? "text-down" : undefined} />
          <Metric label="Risk breaks" value={String(risk.violations.length)} className={risk.violations.length ? "text-down" : undefined} />
        </div>
        <p className="text-[11px] text-muted">A risk break is a trade with a risk mistake recorded, or risking over 1.5× your average.</p>
      </Section>

      <OwnCategories />
    </div>
  );
}

function OwnCategories() {
  const labels = useJournalLabels();
  const [emotion, setEmotion] = useState("");
  const [mistake, setMistake] = useState({ name: "", group: "strategy" });
  const [error, setError] = useState<string | null>(null);
  const run = (p: Promise<unknown>) => p.then(() => { labels.reload(); setError(null); }, (e) => setError(errorMessage(e)));
  const own = (items: typeof labels.emotions) => items.filter((c) => !c.isDefault);
  return (
    <Section title="Your own emotions and mistakes">
      <div className="grid gap-3 md:grid-cols-2">
        <div className="flex flex-col gap-1.5">
          <div className="flex gap-2">
            <input aria-label="New emotion" value={emotion} maxLength={40} placeholder="e.g. Bored" onChange={(e) => setEmotion(e.target.value)} className={input} />
            <button type="button" disabled={!emotion.trim()} onClick={() => void run(addEmotionCategory({ name: emotion.trim() }).then(() => setEmotion("")))} className={button}>Add emotion</button>
          </div>
          <ul className="flex flex-wrap gap-1">
            {own(labels.emotions).map((c) => (
              <li key={c.id} className="flex items-center gap-1 rounded-full border border-line py-0.5 pl-2 pr-1 text-xs">
                {c.name}
                <button type="button" aria-label={`Delete ${c.name}`} onClick={() => void run(deleteEmotionCategory(c.id))} className="text-muted hover:text-danger"><MdDeleteOutline size={13} /></button>
              </li>
            ))}
          </ul>
        </div>
        <div className="flex flex-col gap-1.5">
          <div className="flex gap-2">
            <input aria-label="New mistake" value={mistake.name} maxLength={80} placeholder="e.g. Traded the news" onChange={(e) => setMistake({ ...mistake, name: e.target.value })} className={input} />
            <select aria-label="Mistake group" value={mistake.group} onChange={(e) => setMistake({ ...mistake, group: e.target.value })} className={clsx(input, "w-36")}>
              {["entry", "risk", "management", "psychology", "strategy"].map((g) => <option key={g} value={g}>{g}</option>)}
            </select>
            <button type="button" disabled={!mistake.name.trim()} onClick={() => void run(addMistakeCategory({ name: mistake.name.trim(), group: mistake.group }).then(() => setMistake({ ...mistake, name: "" })))} className={button}>Add</button>
          </div>
          <ul className="flex flex-wrap gap-1">
            {own(labels.mistakes).map((c) => (
              <li key={c.id} className="flex items-center gap-1 rounded-full border border-line py-0.5 pl-2 pr-1 text-xs">
                {c.name}
                <button type="button" aria-label={`Delete ${c.name}`} onClick={() => void run(deleteMistakeCategory(c.id))} className="text-muted hover:text-danger"><MdDeleteOutline size={13} /></button>
              </li>
            ))}
          </ul>
        </div>
      </div>
      {error && <p className="text-xs text-danger">{error}</p>}
    </Section>
  );
}
