"use client";

import clsx from "clsx";
import { useState } from "react";
import { MdContentCopy } from "react-icons/md";
import { LAYERS, MAX_LIVE_CHOICES, STATUS_LABEL, colorOf, type LayerId, type PAKind, type ScopeFilter } from "@/lib/priceaction";
import { revealPriceAction } from "@/components/chart/priceaction/PriceActionAdapter";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { setLayer, setMaxLive, setPriceActionEnabled, setScope, setShowHistory } from "@/store/slices/priceActionSlice";
import { usePriceActionView } from "./usePriceActionView";

/**
 * Price action panel (Price Action SRS §18.5), a tab in the right sidebar:
 *   - on/off switch, current internal and external structure;
 *   - a switch per layer with how many objects are live / in total;
 *   - which structure to show (internal, external, both) and whether to show finished objects;
 *   - the newest events (BOS, CHoCH, sweeps, session breakouts) — click one to jump to it;
 *   - diagnostics for debugging: data problems, timings, detector errors, last correction,
 *     and "Copy debug info".
 */

/** Which store kinds each layer counts. */
const LAYER_KINDS: Record<LayerId, PAKind[]> = {
  structure: ["bos", "choch"],
  swings: ["swing"],
  liquidity: ["liquidity"],
  fvg: ["fvg"],
  orderblocks: ["orderblock"],
  zones: ["zone"],
  sr: ["sr"],
  levels: ["level"],
  opens: [],
  sessions: ["session"],
  patterns: ["pattern"],
};

const BIAS_COLOR: Record<string, string> = { bullish: "text-up", bearish: "text-down", ranging: "text-amber-400", undetermined: "text-muted" };

export default function PriceActionPanel() {
  const dispatch = useAppDispatch();
  const settings = useAppSelector((s) => s.priceAction);
  const { summary, recent } = usePriceActionView();
  const [copied, setCopied] = useState(false);

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto text-sm">
      <label className="flex min-h-11 shrink-0 cursor-pointer items-center justify-between gap-3 border-b border-line px-3">
        <span>
          <span className="block font-medium text-fg">Automatic price action</span>
          <span className="block text-xs text-muted">Structure, liquidity, FVGs, order blocks and more, detected from closed candles</span>
        </span>
        <input type="checkbox" role="switch" checked={settings.enabled} onChange={(e) => dispatch(setPriceActionEnabled(e.target.checked))} className="h-4 w-4 shrink-0 accent-[var(--color-accent)]" aria-label="Automatic price action" />
      </label>

      {settings.enabled && (
        <>
          {summary && (
            <div className="grid shrink-0 grid-cols-2 gap-2 border-b border-line px-3 py-2 text-xs">
              {(["external", "internal"] as const).map((scope) => (
                <div key={scope}>
                  <div className="text-muted capitalize">{scope} structure</div>
                  <div className={clsx("font-medium capitalize", BIAS_COLOR[summary.bias[scope]])}>{summary.bias[scope]}</div>
                </div>
              ))}
            </div>
          )}

          <section aria-label="Layers" className="shrink-0 border-b border-line py-1">
            {LAYERS.map((l) => {
              const c = LAYER_KINDS[l.id].reduce((acc, k) => ({ live: acc.live + (summary?.counts[k]?.live ?? 0), total: acc.total + (summary?.counts[k]?.total ?? 0) }), { live: 0, total: 0 });
              return (
                <label key={l.id} className="flex min-h-9 cursor-pointer items-center gap-2 px-3 hover:bg-hover" title={l.help}>
                  <input type="checkbox" checked={settings.layers[l.id]} onChange={(e) => dispatch(setLayer({ layer: l.id, on: e.target.checked }))} className="h-3.5 w-3.5 accent-[var(--color-accent)]" />
                  <span className="flex-1 text-fg">{l.name}</span>
                  {c.total > 0 && <span className="text-xs tabular-nums text-muted">{c.live > 0 ? `${c.live} live · ` : ""}{c.total}</span>}
                </label>
              );
            })}
          </section>

          <section className="shrink-0 space-y-2 border-b border-line px-3 py-2 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="text-muted">Structure shown</span>
              <select value={settings.scope} onChange={(e) => dispatch(setScope(e.target.value as ScopeFilter))} className="h-7 rounded border border-line bg-transparent px-1 text-fg [&>option]:bg-raised" aria-label="Structure shown">
                <option value="both">Internal and external</option>
                <option value="external">External only</option>
                <option value="internal">Internal only</option>
              </select>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-muted">Live zones and levels drawn per type</span>
              <select value={settings.maxLive} onChange={(e) => dispatch(setMaxLive(Number(e.target.value)))} className="h-7 rounded border border-line bg-transparent px-1 text-fg [&>option]:bg-raised" aria-label="Live zones and levels drawn per type">
                {MAX_LIVE_CHOICES.map((n) => <option key={n} value={n}>{n === 0 ? "All" : `Newest ${n}`}</option>)}
              </select>
            </div>
            <label className="flex cursor-pointer items-center justify-between gap-2">
              <span className="text-muted">Show finished objects (mitigated, swept, broken)</span>
              <input type="checkbox" checked={settings.showHistory} onChange={(e) => dispatch(setShowHistory(e.target.checked))} className="h-3.5 w-3.5 accent-[var(--color-accent)]" />
            </label>
          </section>

          <section aria-label="Recent events" className="shrink-0 border-b border-line">
            <h3 className="px-3 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wide text-muted">Recent events</h3>
            {recent.length === 0 && <p className="px-3 pb-2 text-xs text-muted">No structure breaks or sweeps yet.</p>}
            <ul className="max-h-60 overflow-y-auto pb-1">
              {recent.map((o) => (
                <li key={o.id}>
                  <button type="button" onClick={() => revealPriceAction(o)} className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs hover:bg-hover">
                    <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: colorOf(o) }} aria-hidden />
                    <span className="min-w-0 flex-1 truncate text-fg">
                      {o.kind === "bos" ? "BOS" : o.kind === "choch" ? "CHoCH" : o.kind === "sweep" ? "Liquidity sweep" : o.type}
                      <span className="text-muted"> · {o.direction}{o.meta.scope ? ` · ${o.meta.scope}` : ""}</span>
                    </span>
                    <span className="shrink-0 tabular-nums text-muted">{fmtTime(o.confirmedTime)}</span>
                  </button>
                </li>
              ))}
            </ul>
          </section>

          {summary && (
            <section aria-label="Diagnostics" className="shrink-0 space-y-1 px-3 py-2 text-xs">
              <h3 className="text-[11px] font-semibold uppercase tracking-wide text-muted">Diagnostics</h3>
              <Row k="Candles analysed">{summary.processed} of {summary.bars}{summary.developing ? ` · ${summary.developing} developing` : ""}</Row>
              <Row k="Last calculation">{summary.mode}, {summary.ms.toFixed(1)} ms</Row>
              <Row k="Data problems">{summary.dataProblems === 0 ? "none" : `${summary.dataProblems} candles skipped`}{summary.gaps ? ` · ${summary.gaps} gaps` : ""}</Row>
              {summary.lastCorrection && <Row k="Last correction">{summary.lastCorrection}</Row>}
              {summary.errors.map((e) => (
                <p key={e.detector} className="text-down">Detector “{e.detector}” stopped at candle {e.atBar}: {e.message}</p>
              ))}
              <button
                type="button"
                onClick={() => void navigator.clipboard?.writeText(JSON.stringify({ settings, summary, at: new Date().toISOString() }, null, 2)).then(() => setCopied(true))}
                className="mt-1 flex h-7 items-center gap-1.5 rounded border border-line px-2 text-fg hover:bg-hover"
              >
                <MdContentCopy size={13} /> {copied ? "Copied" : "Copy debug info"}
              </button>
              <p className="text-muted">Console: <code>__backtrace.priceAction.help()</code></p>
            </section>
          )}
        </>
      )}
    </div>
  );
}

function Row({ k, children }: { k: string; children: React.ReactNode }) {
  return (
    <div className="flex justify-between gap-3">
      <span className="text-muted">{k}</span>
      <span className="text-right text-fg">{children}</span>
    </div>
  );
}

export const fmtTime = (t: number) => new Date(t * 1000).toISOString().slice(5, 16).replace("T", " ");
export { STATUS_LABEL };
