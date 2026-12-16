import { describe, expect, it } from "vitest";
import { atReplayEnd, defaultReplayStart, indexAtOrBefore, replayCandles, stepCursor } from "./replay";
import reducer, { exitReplay, initialReplayState, setReplayCursor, setReplayPlaying, startReplay } from "@/store/slices/replaySlice";
import { setInstrument } from "@/store/slices/chartSlice";

const bars = Array.from({ length: 300 }, (_, i) => ({ time: 1000 + i * 60, open: i, high: i + 1, low: i - 1, close: i }));

describe("bar replay", () => {
  it("shows bars up to the cursor only", () => {
    expect(replayCandles(bars, 1000 + 9 * 60)).toHaveLength(10);
    expect(replayCandles(bars, 1000 + 9 * 60 + 30)).toHaveLength(10); // between bars (another timeframe's cursor)
    expect(replayCandles(bars, 0)).toHaveLength(0);
    expect(replayCandles(bars, null)).toHaveLength(300);
    expect(indexAtOrBefore(bars, 10 ** 9)).toBe(299);
  });

  it("steps through bars and stops at the ends", () => {
    expect(stepCursor(bars, 1000, 1)).toBe(1060);
    expect(stepCursor(bars, 1000, -1)).toBe(1000);
    expect(stepCursor(bars, bars[299].time, 5)).toBe(bars[299].time);
    expect(atReplayEnd(bars, bars[299].time)).toBe(true);
    expect(atReplayEnd(bars, bars[10].time)).toBe(false);
    expect(defaultReplayStart(bars)).toBe(bars[149].time);
    expect(stepCursor([], 1000, 1)).toBeNull();
  });

  it("starts by choosing a bar, plays only with a start, and resets on another market", () => {
    let s = reducer(initialReplayState, startReplay());
    expect(s).toMatchObject({ active: true, selecting: true });
    s = reducer(s, setReplayPlaying(true));
    expect(s.playing).toBe(false); // nothing to play from yet
    s = reducer(s, setReplayCursor(1060));
    expect(s).toMatchObject({ selecting: false, cursor: 1060 });
    s = reducer(reducer(s, setReplayPlaying(true)), setInstrument("deriv:R_75"));
    expect(s).toEqual(initialReplayState);
    expect(reducer({ ...s, active: true }, exitReplay())).toEqual(initialReplayState);
  });
});
