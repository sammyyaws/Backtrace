"use client";

import clsx from "clsx";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { MdClose, MdEditCalendar, MdQueryStats, MdPause, MdPlayArrow, MdSkipNext, MdSkipPrevious, MdOutlineAdsClick } from "react-icons/md";
import { atReplayEnd, defaultReplayStart, stepCursor } from "@/lib/replay";
import type { Candle } from "@/lib/market/types";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import {
  exitReplay,
  REPLAY_BAR_LIMIT,
  REPLAY_SPEEDS,
  selectReplayStart,
  setReplayCursor,
  setReplayDate,
  setReplayPlaying,
  setReplaySpeed,
  type ReplaySpeed,
} from "@/store/slices/replaySlice";
import { openBottomPanelTab } from "@/store/slices/uiSlice";

interface Props {
  /** Every loaded bar (the replay shows those up to its cursor). */
  candles: readonly Candle[];
  /** Price decimals, for the shown bar's close. */
  precision: number;
}

function formatTime(t: number): string {
  const d = new Date(t * 1000);
  return d.toISOString().slice(0, 16).replace("T", " ");
}

/** Unix seconds -> the value of a datetime-local input, in UTC ("2024-03-04T09:30"). */
function toInputValue(t: number): string {
  return new Date(t * 1000).toISOString().slice(0, 16);
}

/** A datetime-local value, read as UTC -> Unix seconds (null if incomplete). */
function fromInputValue(v: string): number | null {
  const ms = Date.parse(`${v}:00Z`);
  return Number.isFinite(ms) ? Math.floor(ms / 1000) : null;
}

const DAY = 86_400;

/** Pick the replay's start date and time (UTC). */
function DatePicker({ initial, onStart, onClose }: { initial: number | null; onStart: (t: number) => void; onClose: () => void }) {
  // Without a place yet, 30 days back.
  const [value, setValue] = useState(() => toInputValue(initial ?? Math.floor(Date.now() / 1000) - 30 * DAY));
  const [max] = useState(() => toInputValue(Math.floor(Date.now() / 1000)));
  const chosen = fromInputValue(value);
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (chosen !== null) onStart(chosen);
      }}
      className="absolute bottom-full left-1/2 mb-2 w-72 -translate-x-1/2 rounded-md border border-line bg-raised p-3 shadow-xl"
    >
      <label htmlFor="replay-date" className="mb-1 block text-xs font-medium text-fg">
        Start replay from
      </label>
      <input
        id="replay-date"
        type="datetime-local"
        value={value}
        max={max}
        onChange={(e) => setValue(e.target.value)}
        className="h-9 w-full rounded border border-line bg-panel px-2 text-sm text-fg [color-scheme:inherit] max-md:text-base"
      />
      <p className="mt-1 text-[11px] text-muted">Times are UTC. Or close this and click a bar on the chart.</p>
      <div className="mt-2 flex justify-end gap-2">
        <button type="button" onClick={onClose} className="h-8 rounded px-3 text-xs text-muted hover:bg-hover hover:text-fg">
          Close
        </button>
        <button type="submit" disabled={chosen === null} className="h-8 rounded bg-accent px-3 text-xs font-medium text-on-accent disabled:opacity-40">
          Start here
        </button>
      </div>
    </form>
  );
}

/** Bars shown since the replay's start (its first bar not counted). */
export function barsPlayed(candles: readonly Candle[], origin: number | null, cursor: number | null): number {
  if (origin === null || cursor === null) return 0;
  let n = 0;
  for (const c of candles) if (c.time > origin && c.time <= cursor) n++;
  return n;
}

/** Shown when a plain replay reaches REPLAY_BAR_LIMIT: points to backtesting sessions for the rest. */
function LimitNotice({ onBacktest, onRestart, onClose }: { onBacktest: () => void; onRestart: () => void; onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);
  const theme = useAppSelector((s) => s.ui.theme);
  // In a portal (the replay bar is transformed, which would make a fixed overlay sit inside it), so it
  // carries the theme class itself.
  return createPortal(
    <div className={clsx(theme, "fixed inset-0 z-40 flex items-center justify-center bg-overlay p-4 text-fg")} onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="replay-limit-title"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-sm rounded-lg border border-line bg-raised p-4 shadow-2xl"
      >
        <h2 id="replay-limit-title" className="flex items-center gap-2 text-sm font-semibold text-fg">
          <MdQueryStats size={18} className="text-accent" /> Replay limit reached
        </h2>
        <p className="mt-2 text-sm text-fg-soft">
          Bar replay plays up to {REPLAY_BAR_LIMIT} bars at a time. For full functionality, go to the backtesting interface:
        </p>
        <ul className="mt-2 list-disc space-y-0.5 pl-5 text-xs text-muted">
          <li>Replay as long as you like, from any date</li>
          <li>Place market, limit and stop orders with stop loss and take profit</li>
          <li>Several symbols on one clock, with progress saved</li>
          <li>Statistics, an equity curve and every trade in your journal</li>
        </ul>
        <div className="mt-4 flex flex-wrap justify-end gap-2">
          <button type="button" onClick={onClose} className="h-8 rounded px-3 text-xs text-muted hover:bg-hover hover:text-fg">
            Close
          </button>
          <button type="button" onClick={onRestart} className="h-8 rounded border border-line px-3 text-xs text-fg hover:bg-hover">
            Pick another start
          </button>
          <button type="button" onClick={onBacktest} className="h-8 rounded bg-accent px-3 text-xs font-medium text-on-accent">
            Go to backtesting
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

/**
 * Bar replay controls, floating at the bottom of the chart: pick a start bar, then play (1–10 bars a
 * second), step forward or back, or leave. Play from the start without picking begins 150 bars back.
 */
export default function ReplayBar(props: Props) {
  const active = useAppSelector((s) => s.replay.active);
  // Mounted afresh each time replay starts, so the date picker opens with it.
  return active ? <ReplayControls {...props} /> : null;
}

function ReplayControls({ candles, precision }: Props) {
  const dispatch = useAppDispatch();
  const { active, selecting, cursor, origin, playing, speed, startDate } = useAppSelector((s) => s.replay);
  const [dateOpen, setDateOpen] = useState(cursor === null && startDate === null);
  const [limitOpen, setLimitOpen] = useState(false);
  const played = barsPlayed(candles, origin, cursor);
  const atLimit = played >= REPLAY_BAR_LIMIT;
  const cursorRef = useRef(cursor);
  const candlesRef = useRef(candles);
  const atLimitRef = useRef(atLimit);
  useEffect(() => {
    cursorRef.current = cursor;
    candlesRef.current = candles;
    atLimitRef.current = atLimit;
  }, [cursor, candles, atLimit]);

  // Playing: one bar every 1/speed seconds, stopping at the latest bar.
  useEffect(() => {
    if (!active || !playing) return;
    const timer = setInterval(() => {
      const list = candlesRef.current;
      if (atReplayEnd(list, cursorRef.current)) {
        dispatch(setReplayPlaying(false));
        return;
      }
      if (atLimitRef.current) {
        dispatch(setReplayPlaying(false));
        setLimitOpen(true);
        return;
      }
      const next = stepCursor(list, cursorRef.current, 1);
      if (next !== null) dispatch(setReplayCursor(next));
    }, 1000 / speed);
    return () => clearInterval(timer);
  }, [active, playing, speed, dispatch]);

  const ended = atReplayEnd(candles, cursor);
  const shown = cursor !== null ? candles.findLast((c) => c.time <= cursor) : undefined;

  const ensureStart = (): number | null => {
    if (cursor !== null) return cursor;
    const start = defaultReplayStart(candles);
    if (start !== null) dispatch(setReplayCursor(start));
    return start;
  };
  const step = (n: number) => {
    if (n > 0 && atLimit) return setLimitOpen(true);
    const from = ensureStart();
    const next = stepCursor(candles, from, n);
    if (next !== null) dispatch(setReplayCursor(next));
  };
  const togglePlay = () => {
    if (playing) return void dispatch(setReplayPlaying(false));
    if (atLimit) return setLimitOpen(true);
    if (ensureStart() === null) return;
    dispatch(setReplayPlaying(true));
  };

  const button = "flex h-8 min-w-8 items-center justify-center rounded px-1.5 text-fg-soft hover:bg-hover hover:text-fg disabled:opacity-40 disabled:hover:bg-transparent";

  return (
    <div
      role="toolbar"
      aria-label="Bar replay"
      className="absolute bottom-16 left-1/2 z-20 flex -translate-x-1/2 items-center gap-0.5 rounded-md border border-line bg-raised px-1.5 py-1 shadow-xl max-md:bottom-24 max-md:max-w-[calc(100%-1rem)] max-md:overflow-x-auto"
    >
      {limitOpen && (
        <LimitNotice
          onClose={() => setLimitOpen(false)}
          onRestart={() => {
            setLimitOpen(false);
            dispatch(selectReplayStart());
          }}
          onBacktest={() => {
            setLimitOpen(false);
            dispatch(exitReplay());
            dispatch(openBottomPanelTab("backtesting"));
          }}
        />
      )}
      {dateOpen && (
        <DatePicker
          initial={cursor ?? startDate}
          onStart={(t) => {
            dispatch(setReplayDate(t));
            setDateOpen(false);
          }}
          onClose={() => setDateOpen(false)}
        />
      )}
      <span className="mr-1 shrink-0 rounded bg-accent px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-on-accent">Replay</span>
      <button type="button" title="Start from a date" aria-label="Start from a date" onClick={() => setDateOpen((o) => !o)} className={clsx(button, dateOpen && "bg-hover text-accent")}>
        <MdEditCalendar size={18} />
      </button>
      <button type="button" title="Select a start bar" aria-label="Select a start bar" onClick={() => dispatch(selectReplayStart())} className={clsx(button, selecting && "bg-hover text-accent")}>
        <MdOutlineAdsClick size={18} />
      </button>
      <button type="button" title="Back one bar" aria-label="Back one bar" disabled={selecting || cursor === null} onClick={() => step(-1)} className={button}>
        <MdSkipPrevious size={20} />
      </button>
      <button type="button" title={playing ? "Pause" : "Play"} aria-label={playing ? "Pause" : "Play"} disabled={selecting || ended || candles.length === 0} onClick={togglePlay} className={clsx(button, "text-accent")}>
        {playing ? <MdPause size={22} /> : <MdPlayArrow size={22} />}
      </button>
      <button type="button" title="Forward one bar" aria-label="Forward one bar" disabled={selecting || ended || candles.length === 0} onClick={() => step(1)} className={button}>
        <MdSkipNext size={20} />
      </button>
      <select
        aria-label="Replay speed"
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
      <span className="mx-1.5 shrink-0 text-xs tabular-nums text-muted max-sm:hidden">
        {selecting
          ? "Click a bar on the chart, or pick a date"
          : shown
            ? `${formatTime(shown.time)} · ${shown.close.toFixed(precision)}`
            : startDate !== null
              ? "Loading history…"
              : "Press play to start 150 bars back"}
        {ended && !selecting && " · latest bar"}
      </span>
      {cursor !== null && !selecting && (
        <button
          type="button"
          title={`Bar replay plays up to ${REPLAY_BAR_LIMIT} bars. Backtesting sessions have no limit.`}
          onClick={() => setLimitOpen(true)}
          className={clsx("mr-1 shrink-0 rounded px-1 text-[11px] tabular-nums hover:bg-hover", atLimit ? "text-down" : "text-subtle")}
        >
          {Math.min(played, REPLAY_BAR_LIMIT)}/{REPLAY_BAR_LIMIT}
        </button>
      )}
      <button type="button" title="Leave replay" aria-label="Leave replay" onClick={() => dispatch(exitReplay())} className={button}>
        <MdClose size={18} />
      </button>
    </div>
  );
}
