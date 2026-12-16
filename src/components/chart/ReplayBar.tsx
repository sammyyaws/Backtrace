"use client";

import clsx from "clsx";
import { useEffect, useRef } from "react";
import { MdClose, MdPause, MdPlayArrow, MdSkipNext, MdSkipPrevious, MdOutlineAdsClick } from "react-icons/md";
import { atReplayEnd, defaultReplayStart, stepCursor } from "@/lib/replay";
import type { Candle } from "@/lib/market/types";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import {
  exitReplay,
  REPLAY_SPEEDS,
  selectReplayStart,
  setReplayCursor,
  setReplayPlaying,
  setReplaySpeed,
  type ReplaySpeed,
} from "@/store/slices/replaySlice";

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

/**
 * Bar replay controls, floating at the bottom of the chart: pick a start bar, then play (1–10 bars a
 * second), step forward or back, or leave. Play from the start without picking begins 150 bars back.
 */
export default function ReplayBar({ candles, precision }: Props) {
  const dispatch = useAppDispatch();
  const { active, selecting, cursor, playing, speed } = useAppSelector((s) => s.replay);
  const cursorRef = useRef(cursor);
  const candlesRef = useRef(candles);
  useEffect(() => {
    cursorRef.current = cursor;
    candlesRef.current = candles;
  }, [cursor, candles]);

  // Playing: one bar every 1/speed seconds, stopping at the latest bar.
  useEffect(() => {
    if (!active || !playing) return;
    const timer = setInterval(() => {
      const list = candlesRef.current;
      if (atReplayEnd(list, cursorRef.current)) {
        dispatch(setReplayPlaying(false));
        return;
      }
      const next = stepCursor(list, cursorRef.current, 1);
      if (next !== null) dispatch(setReplayCursor(next));
    }, 1000 / speed);
    return () => clearInterval(timer);
  }, [active, playing, speed, dispatch]);

  if (!active) return null;

  const ended = atReplayEnd(candles, cursor);
  const shown = cursor !== null ? candles.findLast((c) => c.time <= cursor) : undefined;

  const ensureStart = (): number | null => {
    if (cursor !== null) return cursor;
    const start = defaultReplayStart(candles);
    if (start !== null) dispatch(setReplayCursor(start));
    return start;
  };
  const step = (n: number) => {
    const from = ensureStart();
    const next = stepCursor(candles, from, n);
    if (next !== null) dispatch(setReplayCursor(next));
  };
  const togglePlay = () => {
    if (playing) return void dispatch(setReplayPlaying(false));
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
      <span className="mr-1 shrink-0 rounded bg-accent px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-on-accent">Replay</span>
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
        {selecting ? "Click a bar on the chart to start from" : shown ? `${formatTime(shown.time)} · ${shown.close.toFixed(precision)}` : "Press play to start 150 bars back"}
        {ended && !selecting && " · latest bar"}
      </span>
      <button type="button" title="Leave replay" aria-label="Leave replay" onClick={() => dispatch(exitReplay())} className={button}>
        <MdClose size={18} />
      </button>
    </div>
  );
}
