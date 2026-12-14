import { refreshDebugFlags } from "@/lib/indicators/core/debug";
import { PriceActionEngine, query, type PAKind } from "@/lib/priceaction";
import type { PriceActionAdapter } from "./PriceActionAdapter";

/**
 * Price Action Engine — console inspector (installed while a chart is open).
 *
 *   __backtrace.priceAction.help()
 *   __backtrace.priceAction.summary()        data, counts per kind, timings, errors, last correction
 *   __backtrace.priceAction.list(kind?)      table of detections (optionally one kind: "bos", "fvg"...)
 *   __backtrace.priceAction.get(id)          one detection with its full status history and metadata
 *   __backtrace.priceAction.select(id)       highlight it on the chart and open its details
 *   __backtrace.priceAction.knownAt(bar)     what was confirmed by that candle (replay / backtest view)
 *   __backtrace.priceAction.data()           input report: invalid, duplicate, out-of-order candles, gaps
 *   __backtrace.priceAction.state(detector)  a detector's internal state ("swings", "structure", ...)
 *   __backtrace.priceAction.verify()         recompute from scratch AND candle by candle; both must
 *                                            equal the live result (incremental / lookahead check)
 *   __backtrace.priceAction.recompute()      drop cached engines and recalculate
 *   __backtrace.priceAction.debug(on?)       logs each recalculation (localStorage "backtrace:debug")
 */
export function installPriceActionInspector(adapter: PriceActionAdapter): () => void {
  if (typeof window === "undefined") return () => {};
  const w = window as unknown as { __backtrace?: Record<string, unknown> };
  const engine = () => {
    const e = adapter.debugEngine();
    if (!e) throw new Error("Price action is off or not calculated yet. Turn it on in the Price action panel.");
    return e;
  };
  const snap = (e: PriceActionEngine) => JSON.stringify(e.store.order.map((id) => e.store.objects[id]));

  const api = {
    help() {
      console.info(Object.keys(api).join(", "));
    },
    summary() {
      return engine().diagnostics();
    },
    list(kind?: PAKind) {
      const rows = query(engine().store, kind ? { kinds: [kind] } : {}).map((o) => ({
        id: o.id,
        kind: o.kind,
        type: o.type,
        direction: o.direction,
        status: o.status,
        price: o.price,
        created: new Date(o.createdTime * 1000).toISOString(),
        confirmed: new Date(o.confirmedTime * 1000).toISOString(),
      }));
      console.table(rows.slice(-200));
      return rows;
    },
    get(id: string) {
      return structuredClone(adapter.debugStore()?.objects[id]);
    },
    select(id: string) {
      const o = adapter.debugStore()?.objects[id];
      if (!o) return `No detection "${id}"`;
      adapter.reveal(o);
      return o;
    },
    knownAt(bar: number) {
      return query(engine().store, { confirmedBy: bar });
    },
    data() {
      return engine().report;
    },
    state(detector: string) {
      return engine().detectorState(detector);
    },
    verify() {
      const e = engine();
      const m = adapter.debugMarket();
      if (!m) return "no data";
      const opts = { symbol: e.options.symbol, timeframe: e.options.timeframe, tick: e.options.tick, assetClass: e.options.assetClass };
      const now = Date.now() / 1000;
      const batch = new PriceActionEngine(opts);
      batch.update(m.candles, now);
      const sequential = new PriceActionEngine(opts);
      for (let n = 1; n <= m.candles.length; n++) sequential.update(m.candles.slice(0, n), now);
      const live = snap(e);
      const result = { batchMatchesLive: snap(batch) === live, candleByCandleMatchesLive: snap(sequential) === live, objects: e.store.order.length };
      console.table([result]);
      return result;
    },
    recompute() {
      adapter.dropCache();
      return "recalculating";
    },
    debug(on = true) {
      try {
        if (on) localStorage.setItem("backtrace:debug", "priceaction");
        else localStorage.removeItem("backtrace:debug");
      } catch {
        return "localStorage is not available";
      }
      refreshDebugFlags();
      return on ? "debug logging on (console level: Verbose/Debug)" : "debug logging off";
    },
  };

  w.__backtrace = { ...(w.__backtrace ?? {}), priceAction: api };
  return () => {
    if (w.__backtrace?.priceAction === api) delete w.__backtrace.priceAction;
  };
}
