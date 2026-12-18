"use client";

import { useEffect, useRef } from "react";
import { advance, getState, updateSession } from "@/lib/api/backtesting";
import { ApiError } from "@/lib/api/client";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { engineError, engineState, tradesChanged } from "@/store/slices/backtestSlice";
import { importBacktesting } from "@/lib/api/journal";
import { setReplayPlaying, setSessionClock, setSessionSymbols } from "@/store/slices/replaySlice";

/** Stepping back (review) is saved at most this often. */
const SAVE_MS = 2000;
/** While the clock runs ahead of the engine, it is caught up at most this often. */
const ADVANCE_MS = 400;

function message(e: unknown): string {
  return e instanceof ApiError || e instanceof Error ? e.message : "The session couldn't be saved.";
}

/**
 * Keeps an open backtesting session in step with the backend:
 *
 * - The clock moving forward runs the execution engine up to it (POST advance), at most every
 *   ADVANCE_MS and one request at a time, so pending orders, stop-losses and take-profits fill at
 *   the right bar. Stepping back only saves where the trader is reviewing.
 * - The step, speed, and the timeframe last used for each symbol are saved as they change.
 * - Opening a session loads its trading state; leaving saves the clock at once.
 */
export default function SessionSync() {
  const dispatch = useAppDispatch();
  const session = useAppSelector((s) => s.replay.session);
  const clock = useAppSelector((s) => s.replay.clock);
  const speed = useAppSelector((s) => s.replay.speed);
  const instrumentId = useAppSelector((s) => s.chart.instrumentId);
  const timeframe = useAppSelector((s) => s.chart.timeframe);
  const processedUntil = useAppSelector((s) => s.backtest.processedUntil);
  const readOnly = useAppSelector((s) => s.backtest.readOnly);

  const sessionId = session?.id ?? null;
  const inFlight = useRef(false);
  const latest = useRef({ clock, processedUntil });
  useEffect(() => {
    latest.current = { clock, processedUntil };
  }, [clock, processedUntil]);

  // Opening: the engine's state for this session.
  useEffect(() => {
    if (!sessionId) return;
    let live = true;
    getState(sessionId)
      .then((s) => live && dispatch(engineState(s)))
      // Trades made before the journal existed get their journal entries (repeats change nothing).
      .then(() => importBacktesting(sessionId))
      .then(() => live && dispatch(tradesChanged()))
      .catch((e) => live && dispatch(engineError(message(e))));
    return () => {
      live = false;
    };
  }, [sessionId, dispatch]);

  // The clock: forward runs the engine (throttled, not debounced: while playing the clock moves every
  // few milliseconds), back saves the review position.
  const advanceTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    if (!sessionId || clock === null || processedUntil === null || readOnly) return;
    if (clock <= processedUntil) return;
    if (inFlight.current || advanceTimer.current) return; // the reply (or the timer) picks up the latest clock
    advanceTimer.current = setTimeout(() => {
      advanceTimer.current = null;
      const to = latest.current.clock;
      if (to === null) return;
      inFlight.current = true;
      advance(sessionId, to)
        .then((s) => {
          dispatch(engineState(s));
          // The backend stops at the session's end (or the present): so does the clock.
          if (s.session.processedUntil < to) {
            dispatch(setReplayPlaying(false));
            dispatch(setSessionClock(s.session.processedUntil));
          }
        })
        .catch((e) => {
          dispatch(engineError(message(e)));
          dispatch(setReplayPlaying(false));
        })
        .finally(() => {
          inFlight.current = false;
        });
    }, ADVANCE_MS);
  }, [sessionId, clock, processedUntil, readOnly, dispatch]);
  useEffect(
    () => () => {
      if (advanceTimer.current) clearTimeout(advanceTimer.current);
      advanceTimer.current = null;
    },
    [sessionId],
  );
  useEffect(() => {
    if (!sessionId || clock === null || processedUntil === null || readOnly || clock > processedUntil) return;
    const timer = setTimeout(() => void updateSession(sessionId, { currentTime: clock }).catch(() => undefined), SAVE_MS);
    return () => clearTimeout(timer);
  }, [sessionId, clock, processedUntil, readOnly]);

  // Leaving: catch the engine up to where the trader stopped (or save the review position).
  useEffect(() => {
    const id = sessionId;
    return () => {
      if (!id) return;
      const { clock: c, processedUntil: p } = latest.current;
      if (c === null || p === null) return;
      if (c > p) void advance(id, c).catch(() => undefined);
      else void updateSession(id, { currentTime: c }).catch(() => undefined);
    };
  }, [sessionId]);

  // The step and speed.
  const step = session?.step;
  useEffect(() => {
    if (sessionId && step && !readOnly) void updateSession(sessionId, { step }).catch(() => undefined);
  }, [sessionId, step, readOnly]);
  useEffect(() => {
    if (sessionId && !readOnly) void updateSession(sessionId, { speed: String(speed) }).catch(() => undefined);
  }, [sessionId, speed, readOnly]);

  // The timeframe last used for the symbol on the chart.
  useEffect(() => {
    if (!session || readOnly) return;
    const symbols = session.symbols.map((s) => (s.instrumentId === instrumentId && s.timeframe !== timeframe ? { ...s, timeframe } : s));
    if (symbols.every((s, i) => s === session.symbols[i])) return;
    dispatch(setSessionSymbols(symbols));
    void updateSession(session.id, { symbols }).catch(() => undefined);
  }, [session, instrumentId, timeframe, readOnly, dispatch]);

  return null;
}
