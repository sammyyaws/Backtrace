import { describe, expect, it } from "vitest";
import { barsPlayed } from "@/components/chart/ReplayBar";
import reducer, { initialReplayState, selectReplayStart, setReplayCursor, setReplayDate, startReplay } from "./replaySlice";

const bars = Array.from({ length: 10 }, (_, i) => ({ time: i * 60, open: 1, high: 1, low: 1, close: 1 }));

describe("plain replay bar limit", () => {
  it("counts bars from where the replay started", () => {
    let s = reducer(initialReplayState, startReplay());
    s = reducer(s, setReplayCursor(120)); // picked a start bar
    expect(s.origin).toBe(120);
    s = reducer(s, setReplayCursor(300)); // played forward
    expect(s.origin).toBe(120);
    expect(barsPlayed(bars, s.origin, s.cursor)).toBe(3);
  });

  it("a new start, or a start date, starts the count again", () => {
    let s = reducer(reducer(initialReplayState, startReplay()), setReplayCursor(60));
    s = reducer(reducer(s, selectReplayStart()), setReplayCursor(240));
    expect(s.origin).toBe(240);
    s = reducer(s, setReplayDate(0));
    expect(s.origin).toBeNull();
  });
});
