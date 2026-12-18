"use client";

import { useEffect, useState } from "react";
import { listNotes, listScreenshots, type Note, type Screenshot } from "@/lib/api/journal";
import { errorMessage } from "@/lib/backtesting/useTrading";
import Screenshots from "@/components/journal/Screenshots";
import { Notes, SESSION_NOTE_CATEGORIES } from "@/components/journal/TradeJournal";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { setReplayPlaying, setSessionClock } from "@/store/slices/replaySlice";

/**
 * Notes about the whole session (backtesting spec 8), each stamped with the replay time it was written
 * at (click the time to go back there), and the session's screenshots.
 */
export default function SessionNotesPanel() {
  const dispatch = useAppDispatch();
  const sessionId = useAppSelector((s) => s.replay.session?.id ?? null);
  const clock = useAppSelector((s) => s.replay.clock);
  const instrumentId = useAppSelector((s) => s.chart.instrumentId);
  const processedUntil = useAppSelector((s) => s.backtest.processedUntil);
  const [notes, setNotes] = useState<Note[] | null>(null);
  const [shots, setShots] = useState<Screenshot[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!sessionId) return;
    let live = true;
    Promise.all([listNotes({ backtestSession: sessionId }), listScreenshots({ backtestSession: sessionId })])
      .then(([n, s]) => {
        if (!live) return;
        setNotes(n);
        setShots(s);
      })
      .catch((e) => live && setError(errorMessage(e)));
    return () => {
      live = false;
    };
  }, [sessionId]);

  if (!sessionId) return null;
  if (!notes) return <p className="p-3 text-xs text-muted">{error ?? "Loading…"}</p>;

  return (
    <div className="flex flex-col gap-4 p-3 lg:flex-row">
      <div className="min-w-0 flex-1">
        <h3 className="mb-2 text-sm font-semibold text-fg">Session notes</h3>
        <Notes
          notes={notes}
          context={{ backtestSessionId: sessionId, instrumentId }}
          categories={SESSION_NOTE_CATEGORIES}
          replayTime={clock}
          onChange={setNotes}
          onJump={(t) => {
            dispatch(setReplayPlaying(false));
            dispatch(setSessionClock(processedUntil !== null ? Math.min(t, processedUntil) : t));
          }}
        />
      </div>
      <div className="min-w-0 lg:w-[45%]">
        <h3 className="mb-2 text-sm font-semibold text-fg">Screenshots</h3>
        <Screenshots shots={shots} onChange={setShots} meta={{ backtestSessionId: sessionId, instrumentId, chartTime: clock ?? undefined }} />
      </div>
    </div>
  );
}
