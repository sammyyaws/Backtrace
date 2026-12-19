"use client";

import clsx from "clsx";
import { useEffect, useRef, useState } from "react";
import { MdClose, MdPause, MdPlayArrow, MdSkipNext, MdSkipPrevious } from "react-icons/md";
import { SESSION_STEPS } from "@/lib/api/backtesting";
import { money as fmtMoney } from "./format";
import SnapshotButton from "./SnapshotButton";
import { getInstrument, providerLabel } from "@/lib/market/instruments";
import { timeframeSeconds, type Timeframe } from "@/lib/market/timeframes";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { setInstrument, setTimeframe } from "@/store/slices/chartSlice";
import {
  exitReplay,
  REPLAY_SPEEDS,
  setReplayPlaying,
  setReplaySpeed,
  setSessionClock,
  setSessionStep,
  type ReplaySpeed,
} from "@/store/slices/replaySlice";

interface Props {
  /** Whether the current chart has any bars at the clock (a source may not reach back that far). */
  hasData: boolean;
  loading: boolean;
}

function formatClock(t: number): string {
  const d = new Date(t * 1000);
  const day = d.toLocaleDateString("en-GB", { weekday: "short", day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" });
  return `${day} ${d.toISOString().slice(11, 16)} UTC`;
}

/**
 * Backtesting session controls, floating at the bottom of the chart: the session's symbols (switching
 * keeps the clock), the clock itself, step back/forward by the session's step, play at 1-10 steps a
 * second, and leave (progress is saved by SessionSync).
 */
export default function SessionBar({ hasData, loading }: Props) {
  const dispatch = useAppDispatch();
  const { session, clock, playing, speed } = useAppSelector((s) => s.replay);
  const currentId = useAppSelector((s) => s.chart.instrumentId);
  const processedUntil = useAppSelector((s) => s.backtest.processedUntil);
  const account = useAppSelector((s) => s.backtest.account);
  const readOnly = useAppSelector((s) => s.backtest.readOnly);
  const clockRef = useRef(clock);
  useEffect(() => {
    clockRef.current = clock;
  }, [clock]);

  const stepSeconds = session ? (timeframeSeconds(session.step) ?? 3600) : 3600;

  const endTime = session?.endTime ?? null;
  // The present, refreshed now and then: the clock can't pass it (or the session's end).
  const [now, setNow] = useState(() => Math.floor(Date.now() / 1000));
  useEffect(() => {
    const timer = setInterval(() => setNow(Math.floor(Date.now() / 1000)), 30_000);
    return () => clearInterval(timer);
  }, []);
  const limit = () => Math.min(now, endTime ?? Infinity);

  // Playing: one step every 1/speed seconds, up to the end (or the present).
  useEffect(() => {
    if (!session || !playing) return;
    const timer = setInterval(() => {
      const next = (clockRef.current ?? session.startTime) + stepSeconds;
      if (next > Math.min(Math.floor(Date.now() / 1000), endTime ?? Infinity)) {
        dispatch(setReplayPlaying(false));
        return;
      }
      dispatch(setSessionClock(next));
    }, 1000 / speed);
    return () => clearInterval(timer);
  }, [session, playing, speed, stepSeconds, endTime, dispatch]);

  if (!session || clock === null) return null;

  const step = (n: number) => dispatch(setSessionClock(Math.min(limit(), clock + n * stepSeconds)));
  const atStart = clock <= session.startTime;
  const atEnd = clock >= limit();
  const reviewing = processedUntil !== null && clock < processedUntil;
  const button =
    "flex h-8 min-w-8 items-center justify-center rounded px-1.5 text-fg-soft hover:bg-hover hover:text-fg disabled:opacity-40 disabled:hover:bg-transparent";

  return (
    <div
      role="toolbar"
      aria-label="Backtesting session"
      className="absolute bottom-16 left-1/2 z-20 flex max-w-[calc(100%-1rem)] -translate-x-1/2 flex-col gap-1 rounded-md border border-line bg-raised px-2 py-1.5 shadow-xl max-md:bottom-auto max-md:top-12 max-md:w-[calc(100%-1rem)]"
    >
      {/* The session's symbols: switching keeps the clock. */}
      <div className="flex items-center gap-1 overflow-x-auto [scrollbar-width:none]">
        <span className="mr-1 shrink-0 rounded bg-accent px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-on-accent">
          Backtest
        </span>
        <span className="mr-1 max-w-40 shrink-0 truncate text-xs font-medium text-fg" title={session.name}>
          {session.name}
        </span>
        {session.symbols.map((s) => {
          const instrument = getInstrument(s.instrumentId);
          const current = s.instrumentId === currentId;
          return (
            <button
              key={s.instrumentId}
              type="button"
              title={instrument ? `${instrument.name} · ${providerLabel(instrument.provider)}` : s.instrumentId}
              onClick={() => {
                if (current) return;
                dispatch(setInstrument(s.instrumentId));
                dispatch(setTimeframe(s.timeframe));
              }}
              className={clsx(
                "h-7 shrink-0 rounded-full border px-2.5 text-xs",
                current ? "border-accent bg-accent text-on-accent" : "border-line text-muted hover:bg-hover hover:text-fg",
              )}
            >
              {instrument?.symbol ?? s.instrumentId.split(":")[1]}
            </button>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center gap-0.5">
        <button type="button" title="Back one step" aria-label="Back one step" disabled={atStart || playing} onClick={() => step(-1)} className={button}>
          <MdSkipPrevious size={20} />
        </button>
        <button
          type="button"
          title={playing ? "Pause" : "Play"}
          aria-label={playing ? "Pause" : "Play"}
          disabled={!playing && (atEnd || readOnly)}
          onClick={() => dispatch(setReplayPlaying(!playing))}
          className={clsx(button, "text-accent")}
        >
          {playing ? <MdPause size={22} /> : <MdPlayArrow size={22} />}
        </button>
        <button type="button" title="Forward one step" aria-label="Forward one step" disabled={playing || atEnd || readOnly} onClick={() => step(1)} className={button}>
          <MdSkipNext size={20} />
        </button>
        <select
          aria-label="Step"
          title="How far one step moves the clock"
          value={session.step}
          onChange={(e) => dispatch(setSessionStep(e.target.value as Timeframe))}
          className="h-8 rounded border border-line bg-panel px-1 text-xs text-fg"
        >
          {SESSION_STEPS.map((s) => (
            <option key={s} value={s}>
              Step {s}
            </option>
          ))}
        </select>
        <select
          aria-label="Speed"
          value={speed}
          onChange={(e) => dispatch(setReplaySpeed(Number(e.target.value) as ReplaySpeed))}
          className="h-8 rounded border border-line bg-panel px-1 text-xs text-fg"
        >
          {REPLAY_SPEEDS.map((s) => (
            <option key={s} value={s}>
              {s}×
            </option>
          ))}
        </select>
        <SnapshotButton className={button} />
        <span className="mx-1.5 shrink-0 text-xs tabular-nums text-fg-soft">{formatClock(clock)}</span>
        {reviewing && (
          <button
            type="button"
            title="Back to where the session got to (trading is off while looking back)"
            onClick={() => dispatch(setSessionClock(processedUntil))}
            className="shrink-0 rounded border border-warning px-1.5 py-0.5 text-[11px] text-warning hover:bg-hover"
          >
            Looking back · to latest
          </button>
        )}
        {account && (
          <span className="hidden shrink-0 gap-2 px-1 text-[11px] tabular-nums sm:flex">
            <span className="text-muted">
              Bal <span className="text-fg">{fmtMoney(account.balance)}</span>
            </span>
            <span className="text-muted">
              Eq <span className="text-fg">{fmtMoney(account.equity)}</span>
            </span>
            {account.unrealized ? (
              <span className={account.unrealized > 0 ? "text-up" : "text-down"}>{fmtMoney(account.unrealized, true)}</span>
            ) : null}
          </span>
        )}
        {!hasData && loading && <span className="shrink-0 text-[11px] text-muted">Downloading history for this date…</span>}
        {!hasData && !loading && <span className="shrink-0 text-[11px] text-warning">No data from this source at this date</span>}
        <button type="button" title="Save and leave the session" aria-label="Leave session" onClick={() => dispatch(exitReplay())} className={clsx(button, "ml-auto")}>
          <MdClose size={18} />
        </button>
      </div>
    </div>
  );
}
