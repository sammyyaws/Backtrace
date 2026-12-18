"use client";

import clsx from "clsx";
import { useEffect, useState } from "react";
import { completeSession, getState, reopenSession } from "@/lib/api/backtesting";
import { errorMessage } from "@/lib/backtesting/useTrading";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { engineError, engineState, eventsSeen } from "@/store/slices/backtestSlice";
import { exitReplay } from "@/store/slices/replaySlice";
import HistoryPanel from "./HistoryPanel";
import OrderTicket from "./OrderTicket";
import PositionsPanel from "./PositionsPanel";
import SessionNotesPanel from "./SessionNotesPanel";
import SettingsPanel from "./SettingsPanel";
import StatsPanel from "./StatsPanel";
import { price } from "./format";

type Tab = "positions" | "history" | "notes" | "stats" | "settings";

const KIND: Record<string, string> = { filled: "Filled", stop_loss: "Stop-loss hit", take_profit: "Take-profit hit", rejected: "Order rejected" };

/** The Backtesting tab while a session is open: order ticket beside open trades, history, statistics. */
export default function SessionWorkspace() {
  const dispatch = useAppDispatch();
  const session = useAppSelector((s) => s.replay.session);
  const positions = useAppSelector((s) => s.backtest.positions.length + s.backtest.orders.length);
  const readOnly = useAppSelector((s) => s.backtest.readOnly);
  const error = useAppSelector((s) => s.backtest.error);
  const events = useAppSelector((s) => s.backtest.events);
  const [tab, setTab] = useState<Tab>("positions");
  const [busy, setBusy] = useState(false);

  // Fills from the engine show for a few seconds.
  useEffect(() => {
    if (!events.length) return;
    const timer = setTimeout(() => dispatch(eventsSeen()), 6000);
    return () => clearTimeout(timer);
  }, [events, dispatch]);
  const notice = events.length
    ? events
        .slice(-3)
        .map((e) => `${KIND[e.kind] ?? e.kind}: ${e.symbol} ${e.quantity} @ ${price(e.price, e.instrumentId)}${e.trade ? ` (#${e.trade})` : ""}`)
        .join(" · ") + (events.length > 3 ? ` (+${events.length - 3} more)` : "")
    : null;

  if (!session) return null;

  const complete = async () => {
    if (!window.confirm(`Complete "${session.name}"? Open trades close at the current price, pending orders are cancelled, and the session becomes read-only (you can reopen it).`)) return;
    setBusy(true);
    try {
      await completeSession(session.id);
      dispatch(engineState(await getState(session.id)));
      setTab("stats");
    } catch (e) {
      dispatch(engineError(errorMessage(e)));
    } finally {
      setBusy(false);
    }
  };
  const reopen = async () => {
    setBusy(true);
    try {
      await reopenSession(session.id);
      dispatch(engineState(await getState(session.id)));
    } catch (e) {
      dispatch(engineError(errorMessage(e)));
    } finally {
      setBusy(false);
    }
  };

  const tabs: { id: Tab; label: string }[] = [
    { id: "positions", label: positions ? `Open (${positions})` : "Open" },
    { id: "history", label: "History" },
    { id: "notes", label: "Notes" },
    { id: "stats", label: "Statistics" },
    { id: "settings", label: "Settings" },
  ];

  return (
    <div className="flex h-full flex-col md:flex-row">
      {!readOnly && (
        <div className="shrink-0 border-line md:w-72 md:overflow-y-auto md:border-r max-md:border-b">
          <OrderTicket />
        </div>
      )}
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex items-center gap-1 border-b border-line px-2">
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={clsx("h-8 border-b-2 px-2 text-xs", tab === t.id ? "border-accent text-fg" : "border-transparent text-muted hover:text-fg")}
            >
              {t.label}
            </button>
          ))}
          <div className="ml-auto flex items-center gap-2">
            {readOnly && <span className="text-[11px] text-muted">Completed (read-only)</span>}
            <button
              type="button"
              disabled={busy}
              onClick={() => void (readOnly ? reopen() : complete())}
              className="rounded border border-line px-2 py-0.5 text-[11px] text-fg hover:bg-hover disabled:opacity-50"
            >
              {readOnly ? "Reopen" : (
                <>
                  Complete<span className="max-sm:hidden"> session</span>
                </>
              )}
            </button>
            <button type="button" onClick={() => dispatch(exitReplay())} className="rounded border border-line px-2 py-0.5 text-[11px] text-fg hover:bg-hover">
              <span className="max-sm:hidden">Save & </span>leave
            </button>
          </div>
        </div>
        {(notice || error) && (
          <p role="status" className={clsx("border-b border-line px-3 py-1 text-[11px]", error ? "text-danger" : "text-fg")}>
            {error ?? notice}
          </p>
        )}
        <div className="min-h-0 flex-1 overflow-auto">
          {tab === "positions" && <PositionsPanel />}
          {tab === "history" && <HistoryPanel />}
          {tab === "notes" && <SessionNotesPanel />}
          {tab === "stats" && <StatsPanel />}
          {tab === "settings" && <SettingsPanel />}
        </div>
      </div>
    </div>
  );
}
