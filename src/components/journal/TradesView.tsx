"use client";

import clsx from "clsx";
import { useState } from "react";
import type { TradeFilters } from "@/lib/api/journal";
import NewTradeForm from "./NewTradeForm";
import TradeTable from "./TradeTable";
import { Modal, primary } from "./ui";
import { useJournalLabels } from "./useJournalLabels";

/** All journal trades with the extra filters of spec 15 (result, emotion, mistake, rating, search). */
export default function TradesView({ filters }: { filters: TradeFilters }) {
  const labels = useJournalLabels();
  const [extra, setExtra] = useState<TradeFilters>({});
  const [adding, setAdding] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const sel = "h-7 rounded border border-line bg-surface px-1.5 text-xs text-fg";
  const set = (patch: TradeFilters) => setExtra({ ...extra, ...patch });

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-1.5 text-xs">
        <select aria-label="Result" value={extra.result ?? ""} onChange={(e) => set({ result: (e.target.value || undefined) as TradeFilters["result"] })} className={sel}>
          <option value="">Wins and losses</option>
          <option value="win">Winners</option>
          <option value="loss">Losers</option>
          <option value="breakeven">Breakeven</option>
        </select>
        <select aria-label="Emotion" value={extra.emotion ?? ""} onChange={(e) => set({ emotion: e.target.value || undefined })} className={sel}>
          <option value="">Any emotion</option>
          {labels.emotions.map((e) => <option key={e.id} value={e.name}>{e.name}</option>)}
        </select>
        <select aria-label="Mistake" value={extra.mistake ?? ""} onChange={(e) => set({ mistake: e.target.value || undefined })} className={sel}>
          <option value="">Any mistake</option>
          {labels.mistakes.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
        </select>
        <select aria-label="Minimum rating" value={extra.minRating ?? ""} onChange={(e) => set({ minRating: e.target.value ? Number(e.target.value) : undefined })} className={sel}>
          <option value="">Any rating</option>
          {[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n}★ and up</option>)}
        </select>
        <input aria-label="Search" placeholder="Search id, reasons, tags" value={extra.q ?? ""} onChange={(e) => set({ q: e.target.value || undefined })} className={clsx(sel, "w-48")} />
        <button type="button" onClick={() => setAdding(true)} className={clsx(primary, "ml-auto")}>Add trade</button>
      </div>
      <TradeTable filters={{ ...filters, ...extra }} refresh={refresh} />
      {adding && (
        <Modal title="Add a trade" onClose={() => setAdding(false)} wide>
          <NewTradeForm onCreated={() => { setAdding(false); setRefresh((r) => r + 1); }} />
        </Modal>
      )}
    </div>
  );
}
