"use client";

import clsx from "clsx";
import { useEffect, useState, type ReactNode } from "react";
import { MdClose, MdContentCopy, MdRestartAlt } from "react-icons/md";
import { PiLockSimple, PiLockSimpleOpen } from "react-icons/pi";
import {
  LINE_STYLES,
  PLOT_TYPES,
  SOURCES,
  defaultParams,
  defaultStyles,
  getIndicator,
  indicatorLabel,
  validateParams,
  type IndicatorDefinition,
  type IndicatorInstance,
  type IndicatorStyles,
  type OutputDef,
  type ParamDef,
  type ParamValue,
  type Params,
  type PlotType,
} from "@/lib/indicators";
import { getInstrument, providerLabel } from "@/lib/market/instruments";
import { useCatalogVersion } from "@/lib/market/useCatalog";
import { ColorButton } from "@/components/drawing/ColorPicker";
import SymbolPicker from "@/components/workspace/SymbolPicker";
import ToolButton from "@/components/workspace/ToolButton";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { setIndicatorLocked, setIndicatorVisible, updateIndicator } from "@/store/slices/indicatorsSlice";
import { setIndicatorDialog } from "@/store/slices/uiSlice";
import { useIndicatorStatus } from "./useIndicatorView";

/**
 * Indicator Settings dialog (Indicator SRS §5, §6, §19.2).
 *
 *   Inputs  — only the parameters this indicator has (SRS §5 "dynamic"), validated as you type;
 *             Save is disabled while anything is invalid (SRS §18).
 *   Style   — every component separately (SRS §6.5): outputs, levels, fills; colours use the
 *             shared colour picker (SRS §6), plot type, thickness, line style, visibility.
 *   Info    — description and diagnostics for debugging: status, warm-up, calculation mode and
 *             time, errors with stack, and "Copy debug info".
 *
 * Edits are made on a draft; Save applies them, Cancel throws them away. "Defaults" resets the
 * draft. A locked indicator opens read-only.
 */
export default function IndicatorSettingsDialog() {
  const id = useAppSelector((s) => s.ui.indicatorDialogId);
  const inst = useAppSelector((s) => (id ? s.indicators.byId[id] : undefined));
  if (!id || !inst) return null;
  // Keyed by id so switching indicators starts a fresh draft.
  return <Dialog key={id} inst={inst} />;
}

type Tab = "inputs" | "style" | "info";
const field = "h-8 rounded border border-line bg-transparent px-2 text-sm text-fg disabled:opacity-50 [&>option]:bg-raised";

function Dialog({ inst }: { inst: IndicatorInstance }) {
  const dispatch = useAppDispatch();
  const def = getIndicator(inst.type);
  const [tab, setTab] = useState<Tab>(def ? (def.params.length ? "inputs" : "style") : "info");
  const [params, setParams] = useState<Record<string, unknown>>(() => ({ ...inst.params }));
  const [styles, setStyles] = useState<IndicatorStyles>(() => structuredClone(inst.styles));
  const [name, setName] = useState(inst.name ?? "");
  const close = () => dispatch(setIndicatorDialog(null));
  const locked = inst.locked;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && dispatch(setIndicatorDialog(null));
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [dispatch]);

  const errors = def ? validateParams(def, params) : {};
  const invalid = Object.keys(errors).length > 0;
  const save = () => {
    if (!def || invalid || locked) return;
    dispatch(updateIndicator({ id: inst.id, params: params as Params, styles, name: name.trim() || null }));
    close();
  };
  const resetDraft = () => {
    if (!def) return;
    setParams({ ...defaultParams(def) });
    setStyles(defaultStyles(def));
  };

  const tabs: [Tab, string][] = def ? [...(def.params.length ? ([["inputs", "Inputs"]] as [Tab, string][]) : []), ["style", "Style"], ["info", "Info"]] : [["info", "Info"]];
  const autoName = def ? indicatorLabel(def, params as Params) : inst.type;

  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center bg-overlay md:items-center" onPointerDown={(e) => e.target === e.currentTarget && close()}>
      <div role="dialog" aria-modal="true" aria-label={`${def?.name ?? inst.type} settings`} className="flex max-h-[90dvh] w-full flex-col overflow-hidden rounded-t-xl border border-line bg-raised shadow-2xl md:w-[30rem] md:rounded-xl">
        <div className="flex h-12 shrink-0 items-center gap-2 border-b border-line pl-4 pr-2">
          <input
            aria-label="Display name"
            value={name}
            placeholder={autoName}
            maxLength={60}
            disabled={locked}
            onChange={(e) => setName(e.target.value)}
            className="min-w-0 flex-1 bg-transparent text-sm font-semibold text-fg outline-none placeholder:text-fg"
          />
          <ToolButton label={inst.visible ? "Hide indicator" : "Show indicator"} active={!inst.visible} onClick={() => dispatch(setIndicatorVisible({ id: inst.id, visible: !inst.visible }))}>
            <span className="text-xs">{inst.visible ? "Visible" : "Hidden"}</span>
          </ToolButton>
          <ToolButton label={locked ? "Unlock" : "Lock settings"} active={locked} onClick={() => dispatch(setIndicatorLocked({ id: inst.id, locked: !locked }))}>
            {locked ? <PiLockSimple size={16} /> : <PiLockSimpleOpen size={16} />}
          </ToolButton>
          <ToolButton label="Close" onClick={close}>
            <MdClose size={18} />
          </ToolButton>
        </div>

        <div role="tablist" className="flex shrink-0 gap-1 border-b border-line px-2 py-1.5">
          {tabs.map(([t, label]) => (
            <button key={t} role="tab" aria-selected={tab === t} type="button" onClick={() => setTab(t)} className={clsx("rounded px-3 py-1 text-xs", tab === t ? "bg-hover text-accent" : "text-muted hover:text-fg")}>
              {label}
              {t === "inputs" && invalid && <span className="ml-1 text-down">•</span>}
            </button>
          ))}
        </div>

        {locked && <p className="shrink-0 border-b border-line bg-panel px-4 py-2 text-xs text-muted">This indicator is locked. Unlock it to change its settings.</p>}

        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3 text-sm">
          {tab === "inputs" && def && (
            <fieldset disabled={locked} className="space-y-1">
              {def.params.map((p) => (
                <ParamField key={p.key} def={p} value={params[p.key]} error={errors[p.key]} onChange={(v) => setParams((cur) => ({ ...cur, [p.key]: v }))} />
              ))}
            </fieldset>
          )}
          {tab === "style" && def && <StyleEditor def={def} styles={styles} onChange={setStyles} disabled={locked} />}
          {tab === "info" && <InfoTab inst={inst} def={def} />}
        </div>

        <div className="flex shrink-0 items-center gap-2 border-t border-line px-3 py-2">
          <button type="button" onClick={resetDraft} disabled={locked || !def} className="flex h-8 items-center gap-1 rounded px-2 text-xs text-muted hover:bg-hover hover:text-fg disabled:opacity-40">
            <MdRestartAlt size={16} /> Defaults
          </button>
          <span className="flex-1" />
          <button type="button" onClick={close} className="h-8 rounded px-3 text-sm text-muted hover:bg-hover hover:text-fg">
            Cancel
          </button>
          <button type="button" onClick={save} disabled={locked || invalid || !def} className="h-8 rounded bg-accent px-4 text-sm font-medium text-on-accent disabled:opacity-40">
            Save
          </button>
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------------------------------------
 * Inputs
 * --------------------------------------------------------------------------------------------- */

/** A symbol parameter (e.g. a comparison symbol): the shared symbol search in a small dropdown. */
function InstrumentField({ id, value, onChange }: { id: string; value: string; onChange: (v: ParamValue) => void }) {
  useCatalogVersion();
  const [open, setOpen] = useState(false);
  const current = getInstrument(value);
  return (
    <div className="relative">
      <button id={id} type="button" onClick={() => setOpen((o) => !o)} className={clsx(field, "flex w-44 items-center justify-between gap-2 text-left")}>
        <span className="truncate">{current ? current.symbol : value || "Choose symbol"}</span>
        {current && <span className="shrink-0 text-[11px] text-muted">{providerLabel(current.provider)}</span>}
      </button>
      {open && (
        <div className="absolute right-0 top-full z-40 mt-1 w-80 max-w-[90vw] rounded-md border border-line bg-raised shadow-xl">
          <SymbolPicker
            listClassName="max-h-60"
            onPick={(i) => {
              onChange(i.id);
              setOpen(false);
            }}
            onClose={() => setOpen(false)}
          />
        </div>
      )}
    </div>
  );
}

const SOURCE_LABELS: Record<string, string> = { open: "Open", high: "High", low: "Low", close: "Close", hl2: "HL2 (H+L)/2", hlc3: "HLC3 (H+L+C)/3", ohlc4: "OHLC4 (O+H+L+C)/4", hlcc4: "Weighted close (H+L+2C)/4" };

function ParamField({ def, value, error, onChange }: { def: ParamDef; value: unknown; error?: string; onChange: (v: ParamValue) => void }) {
  // Number fields keep the raw text so "1." or "" can be typed; the parsed number is validated.
  const [text, setText] = useState(String(value ?? ""));
  const id = `param-${def.key}`;
  let input: ReactNode;
  switch (def.type) {
    case "int":
    case "number":
      input = (
        <input
          id={id}
          type="number"
          inputMode={def.type === "int" ? "numeric" : "decimal"}
          min={def.min}
          max={def.max}
          step={def.type === "int" ? 1 : def.step ?? "any"}
          value={text}
          aria-invalid={!!error}
          onChange={(e) => {
            setText(e.target.value);
            onChange(e.target.value.trim() === "" ? NaN : Number(e.target.value));
          }}
          className={clsx(field, "w-28 text-right tabular-nums", error && "border-down")}
        />
      );
      break;
    case "source":
      input = (
        <select id={id} value={String(value)} onChange={(e) => onChange(e.target.value)} className={field}>
          {SOURCES.map((s) => <option key={s} value={s}>{SOURCE_LABELS[s]}</option>)}
        </select>
      );
      break;
    case "select":
      input = (
        <select id={id} value={String(value)} onChange={(e) => onChange(e.target.value)} className={field}>
          {def.options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
      );
      break;
    case "bool":
      input = <input id={id} type="checkbox" checked={value === true} onChange={(e) => onChange(e.target.checked)} className="h-4 w-4 accent-[var(--color-accent)]" />;
      break;
    case "instrument":
      input = <InstrumentField id={id} value={String(value ?? "")} onChange={onChange} />;
      break;
  }
  return (
    <div className="py-1">
      <div className="flex min-h-9 items-center justify-between gap-3">
        <label htmlFor={id} className="text-muted">{def.label}</label>
        {input}
      </div>
      {def.help && <p className="text-xs text-muted/80">{def.help}</p>}
      {error && <p role="alert" className="text-xs text-down">{error}</p>}
    </div>
  );
}

/* ------------------------------------------------------------------------------------------------
 * Style
 * --------------------------------------------------------------------------------------------- */

const PLOT_LABELS: Record<PlotType, string> = { line: "Line", step: "Step line", circles: "Circles", area: "Area", baseline: "Baseline area", histogram: "Histogram" };

function StyleEditor({ def, styles, onChange, disabled }: { def: IndicatorDefinition; styles: IndicatorStyles; onChange: (s: IndicatorStyles) => void; disabled: boolean }) {
  const setOut = (key: string, patch: Partial<IndicatorStyles["outputs"][string]>) => onChange({ ...styles, outputs: { ...styles.outputs, [key]: { ...styles.outputs[key], ...patch } } });
  const setLevel = (key: string, patch: Partial<IndicatorStyles["levels"][string]>) => onChange({ ...styles, levels: { ...styles.levels, [key]: { ...styles.levels[key], ...patch } } });
  const setFill = (key: string, patch: Partial<IndicatorStyles["fills"][string]>) => onChange({ ...styles, fills: { ...styles.fills, [key]: { ...styles.fills[key], ...patch } } });

  return (
    <fieldset disabled={disabled} className="space-y-4">
      {def.outputs.map((o) => (
        <OutputEditor key={o.key} out={o} style={styles.outputs[o.key]} onChange={(p) => setOut(o.key, p)} />
      ))}

      {(def.levels ?? []).length > 0 && (
        <section className="space-y-1">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-muted">Levels</h3>
          {def.levels!.map((l) => {
            const s = styles.levels[l.key];
            return (
              <div key={l.key} className="flex min-h-9 items-center gap-2">
                <input type="checkbox" aria-label={`Show ${l.label}`} checked={s.visible} onChange={(e) => setLevel(l.key, { visible: e.target.checked })} className="h-4 w-4 accent-[var(--color-accent)]" />
                <span className="flex-1 text-fg">{l.label}</span>
                <ColorButton label={`${l.label} colour`} color={s.color} opacity={s.opacity} onChange={(c) => setLevel(l.key, { color: c })} onOpacity={(v) => setLevel(l.key, { opacity: v })} />
                <select aria-label={`${l.label} line style`} value={s.lineStyle} onChange={(e) => setLevel(l.key, { lineStyle: e.target.value as typeof s.lineStyle })} className={clsx(field, "capitalize")}>
                  {LINE_STYLES.map((x) => <option key={x} value={x}>{x}</option>)}
                </select>
              </div>
            );
          })}
        </section>
      )}

      {(def.fills ?? []).length > 0 && (
        <section className="space-y-1">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-muted">Fills</h3>
          {def.fills!.map((f) => {
            const s = styles.fills[f.key];
            return (
              <div key={f.key} className="flex min-h-9 items-center gap-2">
                <input type="checkbox" aria-label={`Show ${f.label}`} checked={s.visible} onChange={(e) => setFill(f.key, { visible: e.target.checked })} className="h-4 w-4 accent-[var(--color-accent)]" />
                <span className="flex-1 text-fg">{f.label}</span>
                <ColorButton label={`${f.label} colour`} color={s.color} opacity={s.opacity} onChange={(c) => setFill(f.key, { color: c })} onOpacity={(v) => setFill(f.key, { opacity: v })} />
                {f.colorBelow && <ColorButton label={`${f.label} colour when below`} color={s.colorBelow} opacity={s.opacity} onChange={(c) => setFill(f.key, { colorBelow: c })} onOpacity={(v) => setFill(f.key, { opacity: v })} />}
                <span className="w-9 text-right text-xs tabular-nums text-muted">{Math.round(s.opacity * 100)}%</span>
              </div>
            );
          })}
        </section>
      )}

      <section className="flex min-h-9 items-center justify-between gap-3">
        <span className="text-muted">Decimal places</span>
        <select
          aria-label="Decimal places"
          value={styles.precision ?? "auto"}
          onChange={(e) => onChange({ ...styles, precision: e.target.value === "auto" ? null : Number(e.target.value) })}
          className={field}
        >
          <option value="auto">Default</option>
          {[0, 1, 2, 3, 4, 5, 6, 8].map((n) => <option key={n} value={n}>{n}</option>)}
        </select>
      </section>
    </fieldset>
  );
}

function OutputEditor({ out, style, onChange }: { out: OutputDef; style: IndicatorStyles["outputs"][string]; onChange: (p: Partial<IndicatorStyles["outputs"][string]>) => void }) {
  const isHist = style.plot === "histogram";
  return (
    <section className="space-y-1 rounded border border-line/60 p-2">
      <div className="flex min-h-8 items-center gap-2">
        <input type="checkbox" aria-label={`Show ${out.label}`} checked={style.visible} onChange={(e) => onChange({ visible: e.target.checked })} className="h-4 w-4 accent-[var(--color-accent)]" />
        <span className="flex-1 font-medium text-fg">{out.label}</span>
        <ColorButton label={`${out.label} colour`} color={style.color} opacity={style.opacity} onChange={(c) => onChange({ color: c })} onOpacity={(v) => onChange({ opacity: v })} />
        {style.plot === "baseline" && <ColorButton label={`${out.label} colour below zero`} color={style.colorBelow} opacity={style.opacity} onChange={(c) => onChange({ colorBelow: c })} onOpacity={(v) => onChange({ opacity: v })} />}
      </div>
      {(out.palette ?? []).map((p, i) => (
        <div key={p.key} className="flex min-h-8 items-center justify-between gap-2 pl-6">
          <span className="text-muted">{p.label}</span>
          <ColorButton
            label={`${out.label} ${p.label} colour`}
            color={style.palette[i]}
            opacity={style.opacity}
            onChange={(c) => onChange({ palette: style.palette.map((x, j) => (j === i ? c : x)) })}
            onOpacity={(v) => onChange({ opacity: v })}
          />
        </div>
      ))}
      <div className="flex flex-wrap items-center gap-2 pl-6">
        <select aria-label={`${out.label} plot type`} value={style.plot} onChange={(e) => onChange({ plot: e.target.value as PlotType })} className={field}>
          {PLOT_TYPES.map((p) => <option key={p} value={p}>{PLOT_LABELS[p]}</option>)}
        </select>
        {!isHist && (
          <>
            <select aria-label={`${out.label} thickness`} value={style.lineWidth} onChange={(e) => onChange({ lineWidth: Number(e.target.value) })} className={field}>
              {[1, 2, 3, 4].map((w) => <option key={w} value={w}>{w}px</option>)}
            </select>
            {style.plot !== "circles" && (
              <select aria-label={`${out.label} line style`} value={style.lineStyle} onChange={(e) => onChange({ lineStyle: e.target.value as typeof style.lineStyle })} className={clsx(field, "capitalize")}>
                {LINE_STYLES.map((x) => <option key={x} value={x}>{x}</option>)}
              </select>
            )}
          </>
        )}
        {isHist && (
          <label className="flex items-center gap-2 text-xs text-muted">
            Width
            <input type="range" min={10} max={100} step={5} value={style.columnWidth} onChange={(e) => onChange({ columnWidth: Number(e.target.value) })} aria-label={`${out.label} column width`} />
            <span className="w-8 tabular-nums">{style.columnWidth}%</span>
          </label>
        )}
        {(style.plot === "area" || style.plot === "baseline") && (
          <label className="flex items-center gap-2 text-xs text-muted">
            Fill
            <input type="range" min={0} max={1} step={0.05} value={style.fillOpacity} onChange={(e) => onChange({ fillOpacity: Number(e.target.value) })} aria-label={`${out.label} fill opacity`} />
            <span className="w-8 tabular-nums">{Math.round(style.fillOpacity * 100)}%</span>
          </label>
        )}
      </div>
      {out.displacedIntoPast && <p className="pl-6 text-xs text-muted">Drawn shifted back in time: each bar shows a later bar&apos;s value.</p>}
    </section>
  );
}

/* ------------------------------------------------------------------------------------------------
 * Info / diagnostics
 * --------------------------------------------------------------------------------------------- */

function InfoTab({ inst, def }: { inst: IndicatorInstance; def?: IndicatorDefinition }) {
  const status = useIndicatorStatus(inst.id);
  const [copied, setCopied] = useState(false);
  const debugInfo = () =>
    JSON.stringify(
      { instance: inst, definition: def ? { id: def.id, name: def.name, warmup: def.warmup(inst.params) } : null, status, userAgent: navigator.userAgent, at: new Date().toISOString() },
      null,
      2,
    );
  const rows: [string, ReactNode][] = [
    ["Status", status ? <StatusText key="s" state={status.state} message={status.message} /> : "Not on the chart yet"],
    ["Placement", def ? (inst.paneId === "main" ? "Main chart" : "Separate pane") : "—"],
    ["Bars loaded", status?.bars ?? "—"],
    ["Warm-up bars needed", status?.warmupBars ?? "—"],
    ["First value at bar", status ? (status.firstValid >= 0 ? status.firstValid : "none yet") : "—"],
    ["Last calculation", status?.calc ? `${status.calc.mode}, ${status.calc.processed} bars from #${status.calc.from}, ${status.calc.ms.toFixed(2)} ms` : "—"],
    ["Checkpoints / series", status ? `${status.checkpoints} / ${status.seriesCount}` : "—"],
    ["Instance id", <code key="id" className="select-all text-xs">{inst.id}</code>],
    ["Type", <code key="t" className="text-xs">{inst.type}</code>],
  ];
  return (
    <div className="space-y-3">
      {def ? <p className="text-muted">{def.description}</p> : <p className="text-down">This indicator type isn&apos;t available in this version. Its settings are kept so nothing is lost.</p>}
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-xs">
        {rows.map(([k, v]) => (
          <div key={k} className="contents">
            <dt className="text-muted">{k}</dt>
            <dd className="text-fg">{v}</dd>
          </div>
        ))}
      </dl>
      {status?.detail && (
        <details className="text-xs">
          <summary className="cursor-pointer text-muted">Error details{status.errorAtBar !== undefined && status.errorAtBar >= 0 ? ` (bar ${status.errorAtBar})` : ""}</summary>
          <pre className="mt-1 max-h-40 overflow-auto whitespace-pre-wrap rounded bg-panel p-2 text-[11px] text-muted">{status.detail}</pre>
        </details>
      )}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => void navigator.clipboard?.writeText(debugInfo()).then(() => setCopied(true))}
          className="flex h-8 items-center gap-1.5 rounded border border-line px-3 text-xs text-fg hover:bg-hover"
        >
          <MdContentCopy size={14} /> {copied ? "Copied" : "Copy debug info"}
        </button>
      </div>
      <p className="text-xs text-muted">
        For deeper debugging open the browser console and run <code>__saysticks.indicators.inspect(&quot;{inst.id}&quot;)</code> or{" "}
        <code>__saysticks.indicators.verify(&quot;{inst.id}&quot;)</code>.
      </p>
    </div>
  );
}

function StatusText({ state, message }: { state: string; message?: string }) {
  const color = state === "ok" ? "text-up" : state === "error" || state === "unavailable" ? "text-down" : "text-muted";
  const label = { ok: "Working", warmup: "Warming up", empty: "No values", loading: "Loading", error: "Error", unavailable: "Unavailable" }[state] ?? state;
  return (
    <span className={color}>
      {label}
      {message ? <span className="text-muted"> — {message}</span> : null}
    </span>
  );
}
