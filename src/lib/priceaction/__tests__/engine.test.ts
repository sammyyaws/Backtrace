import { describe, expect, it } from "vitest";
import fixture from "@/lib/indicators/__fixtures__/reference.json";
import { DETECTORS, PriceActionEngine, type RawCandle } from "../index";
import type { Detector } from "../detector";

/**
 * Price Action SRS §19, §20, §23, §24.7: replay, no lookahead, incremental updates, the forming
 * candle, corrections, and error isolation — on 600 realistic candles.
 */

const d = fixture.data;
const ALL: RawCandle[] = d.time.map((t, i) => ({ time: t, open: d.open[i]!, high: d.high[i]!, low: d.low[i]!, close: d.close[i]!, volume: d.volume[i]! }));
const opts = { symbol: "X", timeframe: "1h", tick: 0.0001, assetClass: "crypto" };
const engine = (rows = ALL, extra = {}) => {
  const e = new PriceActionEngine({ ...opts, checkpointEvery: 50, ...extra });
  e.update(rows, 4e9, { lastComplete: true });
  return e;
};
/** Stable JSON of the confirmed store (what must be identical between runs). */
const snapshot = (e: PriceActionEngine) => JSON.stringify(e.store.order.map((id) => e.store.objects[id]));

describe("price action engine", () => {
  const full = engine();

  it("detects every kind of object on realistic data, without errors", () => {
    const kinds = new Set(full.query().map((o) => o.kind));
    for (const k of ["swing", "structure", "bos", "choch", "liquidity", "sweep", "fvg", "orderblock", "zone", "sr", "level", "session", "session-event", "pattern"]) expect(kinds).toContain(k);
    expect(full.errors).toEqual([]);
    expect(full.refusals).toEqual([]);
  });

  it("is deterministic", () => {
    expect(snapshot(engine())).toBe(snapshot(full));
  });

  it("candle-by-candle processing equals one batch (SRS §24.7)", () => {
    const e = new PriceActionEngine({ ...opts, checkpointEvery: 50 });
    for (let n = 1; n <= ALL.length; n++) e.update(ALL.slice(0, n), 4e9, { lastComplete: true });
    expect(snapshot(e)).toBe(snapshot(full));
  });

  it("never uses future candles: replaying to bar N equals processing only the first N candles", () => {
    for (const n of [10, 137, 333]) {
      const replay = engine();
      replay.seek(n);
      expect(snapshot(replay)).toBe(snapshot(engine(ALL.slice(0, n))));
      // And nothing confirmed is dated after the replay position.
      expect(replay.query().every((o) => o.confirmedIndex < n && o.history.every((h) => h.index < n))).toBe(true);
    }
  });

  it("replay forward after going back restores the same history", () => {
    const e = engine();
    e.seek(200);
    e.seek(600);
    expect(snapshot(e)).toBe(snapshot(full));
  });

  it("the forming candle only produces developing objects; the confirmed history doesn't change", () => {
    const lastTime = ALL[ALL.length - 1].time;
    const e = new PriceActionEngine(opts);
    e.update(ALL, lastTime + 1800); // last candle still forming
    const confirmed = snapshot(e);
    expect(e.report.hasOpenCandle).toBe(true);
    expect(e.position).toBe(ALL.length - 1);
    // A wild update of the forming candle: developing objects may change, confirmed ones don't.
    const wild = [...ALL.slice(0, -1), { ...ALL[ALL.length - 1], high: ALL[ALL.length - 1].high * 1.05, close: ALL[ALL.length - 1].close * 1.04 }];
    e.update(wild, lastTime + 1900);
    expect(snapshot(e)).toBe(confirmed);
    expect(e.developing.every((o) => o.developing && (o.confirmedIndex === ALL.length - 1 || o.status === "candidate"))).toBe(true);
    // When it closes, it is processed for real and matches a batch run.
    e.update(wild, lastTime + 3600);
    expect(snapshot(e)).toBe(snapshot(engine(wild)));
  });

  it("a corrected old candle recalculates from a checkpoint and reports what changed (SRS §19.3)", () => {
    const e = engine();
    const fixed = ALL.map((c, i) => (i === 250 ? { ...c, high: c.high * 1.03, close: c.close * 1.02 } : c));
    const info = e.update(fixed, 4e9, { lastComplete: true });
    expect(info.mode).toBe("from-checkpoint");
    expect(info.from).toBe(250);
    expect(info.correction?.index).toBe(250);
    const changes = info.correction!.added.length + info.correction!.removed.length + info.correction!.changed.length;
    expect(changes).toBeGreaterThan(0);
    expect(snapshot(e)).toBe(snapshot(engine(fixed)));
  });

  it("new candles are processed incrementally", () => {
    const e = engine(ALL.slice(0, 590));
    const info = e.update(ALL, 4e9, { lastComplete: true });
    expect(info).toMatchObject({ mode: "append", processed: 10 });
  });

  it("older history loaded in front recalculates everything", () => {
    const e = engine(ALL.slice(100));
    expect(e.update(ALL, 4e9, { lastComplete: true }).mode).toBe("full");
    expect(snapshot(e)).toBe(snapshot(full));
  });

  it("invalid candles never create events", () => {
    const broken = ALL.map((c, i) => (i % 50 === 7 ? { ...c, high: c.low - 1 } : c));
    const e = engine(broken);
    expect(e.report.invalid).toBe(12);
    const bad = new Set(broken.filter((c) => c.high < c.low).map((c) => c.time));
    expect(e.query().some((o) => o.sources.some((s) => bad.has(s.time)))).toBe(false);
  });

  it("a failing detector is switched off and reported; the others keep working (SRS §23)", () => {
    const boom: Detector = { id: "boom", name: "Broken", init: () => ({}), onBar: (_s, bar) => { if (bar.index === 42) throw new Error("kaput"); } };
    const e = engine(ALL, { detectors: [DETECTORS[0], boom, ...DETECTORS.slice(1)] });
    expect(e.errors).toMatchObject([{ detector: "boom", message: "kaput", atBar: 42 }]);
    expect(snapshot(e)).toBe(snapshot(full));
  });

  it("finished objects stay in the history", () => {
    const mitigated = full.query({ kinds: ["fvg"], statuses: ["mitigated"] });
    expect(mitigated.length).toBeGreaterThan(0);
    expect(mitigated.every((o) => o.endIndex !== undefined && o.history.length >= 2)).toBe(true);
  });

  it("queries what was known at a past bar (backtesting interface, SRS §22.4)", () => {
    const known = full.query({ kinds: ["bos", "choch"], confirmedBy: 300 });
    expect(known.length).toBeGreaterThan(0);
    expect(known.every((o) => o.confirmedIndex <= 300)).toBe(true);
  });
});
