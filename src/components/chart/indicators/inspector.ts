import { IndicatorCalculator, getIndicator, indicatorLabel, refreshDebugFlags } from "@/lib/indicators";
import type { IndicatorChartAdapter } from "./IndicatorChartAdapter";

/**
 * Indicator Engine — console inspector for debugging (installed while a chart is open).
 *
 * In the browser console:
 *
 *   __saysticks.indicators.help()          what's available
 *   __saysticks.indicators.list()          table: id, type, label, pane, status, last calc time
 *   __saysticks.indicators.inspect(id)     instance settings, status, calculation state, last values
 *   __saysticks.indicators.values(id, bar) every output's value at a bar (default: latest)
 *   __saysticks.indicators.verify(id?)     recalculate from scratch in a separate calculator and
 *                                          compare with the live (incremental) result; reports the
 *                                          first mismatching bar if any. Use it if a value looks wrong.
 *   __saysticks.indicators.recompute(id?)  throw away cached state and recalculate
 *   __saysticks.indicators.timings()       slowest indicators first
 *   __saysticks.indicators.debug(true)     turn on "indicators:*" debug logging (false to turn off)
 *
 * `id` is the instance id shown in the settings dialog's Diagnostics section.
 */
export function installInspector(adapter: IndicatorChartAdapter): () => void {
  if (typeof window === "undefined") return () => {};
  const w = window as unknown as { __saysticks?: Record<string, unknown> };
  const runtimes = () => adapter.debugRuntimes();
  const statusOf = (id: string) => adapter.view.getSnapshot().status[id];
  const resolve = (id: string) => {
    const rt = runtimes().get(id);
    if (!rt) throw new Error(`No indicator "${id}". Run __saysticks.indicators.list() to see ids.`);
    return rt;
  };

  const api = {
    help() {
      console.info(
        [
          "SaysTicks indicator inspector",
          "  list()             all indicators on this chart",
          "  inspect(id)        settings, status, calculation state, last values",
          "  values(id, bar?)   output values at a bar index (default: latest)",
          "  verify(id?)        compare live results with a from-scratch recalculation",
          "  recompute(id?)     recalculate from scratch",
          "  timings()          calculation times, slowest first",
          "  data()             the dataset indicators are calculated on",
          "  debug(on?)         debug logging on/off (localStorage 'saysticks:debug')",
        ].join("\n"),
      );
    },
    list() {
      const rows = [...runtimes().values()].map((rt) => {
        const st = statusOf(rt.inst.id);
        return {
          id: rt.inst.id,
          type: rt.def.id,
          label: rt.inst.name ?? indicatorLabel(rt.def, rt.inst.params),
          pane: rt.inst.paneId,
          visible: rt.inst.visible,
          status: st?.state,
          message: st?.message ?? "",
          mode: rt.calc.stats.mode,
          ms: Number(rt.calc.stats.ms.toFixed(2)),
        };
      });
      console.table(rows);
      return rows;
    },
    inspect(id: string) {
      const rt = resolve(id);
      const n = rt.calc.result.length;
      const tail: Record<string, number[]> = {};
      rt.def.outputs.forEach((o, k) => (tail[o.key] = Array.from(rt.calc.result.values[k].subarray(Math.max(0, n - 5), n))));
      return {
        instance: structuredClone(rt.inst),
        definition: { id: rt.def.id, name: rt.def.name, warmup: rt.def.warmup(rt.inst.params), outputs: rt.def.outputs.map((o) => o.key) },
        status: statusOf(id),
        stats: rt.calc.stats,
        error: rt.calc.error,
        position: rt.calc.position,
        checkpoints: rt.calc.checkpointCount,
        confirmedLength: rt.calc.result.confirmedLength,
        state: rt.calc.inspectState(),
        lastValues: tail,
      };
    },
    values(id: string, bar?: number) {
      const rt = resolve(id);
      const i = bar ?? rt.calc.result.length - 1;
      return Object.fromEntries(rt.def.outputs.map((o, k) => [o.key, rt.calc.result.values[k][i]]));
    },
    verify(id?: string) {
      const report: { id: string; type: string; ok: boolean; firstMismatch?: string }[] = [];
      for (const rt of runtimes().values()) {
        if (id && rt.inst.id !== id) continue;
        const def = getIndicator(rt.def.id)!;
        const fresh = new IndicatorCalculator(def, rt.inst.params, { label: `${rt.inst.id}:verify` });
        if (rt.fed) fresh.update(rt.fed, { intervalSec: adapter.debugData().interval }, rt.calc.position);
        let mismatch: string | undefined;
        outer: for (let k = 0; k < def.outputs.length; k++) {
          const a = rt.calc.result.values[k], b = fresh.result.values[k];
          for (let i = 0; i < rt.calc.position; i++) {
            const same = a[i] === b[i] || (a[i] !== a[i] && b[i] !== b[i]) || Math.abs(a[i] - b[i]) <= 1e-9 * Math.max(1, Math.abs(b[i]));
            if (!same) {
              mismatch = `${def.outputs[k].key} at bar ${i}: live ${a[i]} vs fresh ${b[i]}`;
              break outer;
            }
          }
        }
        report.push({ id: rt.inst.id, type: def.id, ok: !mismatch, firstMismatch: mismatch });
      }
      console.table(report);
      return report;
    },
    recompute(id?: string) {
      adapter.recompute(id);
      return "recalculating";
    },
    timings() {
      const rows = [...runtimes().values()]
        .map((rt) => ({ id: rt.inst.id, type: rt.def.id, mode: rt.calc.stats.mode, bars: rt.calc.stats.processed, ms: Number(rt.calc.stats.ms.toFixed(3)) }))
        .sort((a, b) => b.ms - a.ms);
      console.table(rows);
      return rows;
    },
    data() {
      const d = adapter.debugData();
      return { dataKey: d.dataKey, bars: d.bars, intervalSec: d.interval, cachedCalculators: d.cacheSize, compareSymbols: d.compares };
    },
    debug(on = true, namespaces = "indicators") {
      try {
        if (on) localStorage.setItem("saysticks:debug", namespaces);
        else localStorage.removeItem("saysticks:debug");
      } catch {
        return "localStorage is not available";
      }
      refreshDebugFlags();
      adapter.refresh();
      return on ? `debug logging on for "${namespaces}" (console level: Verbose/Debug)` : "debug logging off";
    },
  };

  w.__saysticks = { ...(w.__saysticks ?? {}), indicators: api };
  return () => {
    if (w.__saysticks?.indicators === api) delete w.__saysticks.indicators;
  };
}
