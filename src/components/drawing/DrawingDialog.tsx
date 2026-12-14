"use client";

import clsx from "clsx";
import { useEffect, useState, type ReactNode } from "react";
import { MdAdd, MdClose, MdDelete } from "react-icons/md";
import { PiLockSimple, PiLockSimpleOpen } from "react-icons/pi";
import { getTool } from "@/lib/drawing/registry";
import { FONT_FAMILIES, LINE_STYLES } from "@/lib/drawing/style";
import type { Anchor, Drawing, FibLevel, OptionDef } from "@/lib/drawing/types";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { deleteTemplate, saveTemplate } from "@/store/slices/drawingPrefsSlice";
import { updateDrawing, updateDrawings } from "@/store/slices/drawingsSlice";
import { setDrawingDialogOpen } from "@/store/slices/uiSlice";
import ToolButton from "../workspace/ToolButton";
import { ColorButton } from "./ColorPicker";
import { useSelectedDrawings } from "./useSelectedDrawings";

/**
 * Full settings for the selected drawing(s) (Drawing Tools Spec §4, §5): name, style, tool options
 * (Fibonacci levels, text, labels...), exact coordinates, and style templates.
 */
export default function DrawingDialog() {
  const open = useAppSelector((s) => s.ui.drawingDialogOpen);
  const { first } = useSelectedDrawings();
  if (!open || !first) return null;
  return <Dialog />;
}

type Tab = "style" | "options" | "coordinates" | "templates";

const field = "h-8 rounded border border-line bg-transparent px-2 text-sm text-fg [&>option]:bg-raised";

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-h-9 items-center justify-between gap-3">
      <span className="text-muted">{label}</span>
      <div className="flex items-center gap-2">{children}</div>
    </div>
  );
}

function Check({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex min-h-9 cursor-pointer items-center justify-between gap-3">
      <span className="text-fg">{label}</span>
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="h-4 w-4 accent-[var(--color-accent)]" />
    </label>
  );
}

function Dialog() {
  const dispatch = useAppDispatch();
  const { drawings, tools, caps, ids, first, setStyle } = useSelectedDrawings();
  const [tab, setTab] = useState<Tab>("style");
  const close = () => dispatch(setDrawingDialogOpen(false));

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- close only dispatches
  }, []);

  if (!first) return null;
  const tool = getTool(first.tool);
  const single = drawings.length === 1;
  const s = first.style;
  const tabs: [Tab, string][] = [["style", "Style"]];
  if (single && tool?.options?.length) tabs.push(["options", "Options"]);
  if (single) tabs.push(["coordinates", "Coordinates"], ["templates", "Templates"]);
  const locked = drawings.every((d) => d.locked);

  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center bg-overlay md:items-center" onPointerDown={(e) => e.target === e.currentTarget && close()}>
      <div role="dialog" aria-modal="true" aria-label="Drawing settings" className="flex max-h-[88dvh] w-full flex-col overflow-hidden rounded-t-xl border border-line bg-raised shadow-2xl md:w-[28rem] md:rounded-xl">
        <div className="flex h-11 shrink-0 items-center gap-2 border-b border-line pl-4 pr-2">
          {single ? (
            <input
              aria-label="Drawing name"
              value={first.name}
              maxLength={100}
              onChange={(e) => dispatch(updateDrawing({ id: first.id, patch: { name: e.target.value }, label: "Rename", coalesce: "name" }))}
              className="min-w-0 flex-1 bg-transparent text-sm font-semibold text-fg outline-none"
            />
          ) : (
            <h2 className="flex-1 text-sm font-semibold text-fg">{drawings.length} drawings</h2>
          )}
          <ToolButton label={locked ? "Unlock" : "Lock"} active={locked} onClick={() => dispatch(updateDrawings({ ids, patch: { locked: !locked }, label: locked ? "Unlock" : "Lock" }))}>
            {locked ? <PiLockSimple size={16} /> : <PiLockSimpleOpen size={16} />}
          </ToolButton>
          <ToolButton label="Close" onClick={close}>
            <MdClose size={18} />
          </ToolButton>
        </div>

        {tabs.length > 1 && (
          <div role="tablist" className="flex shrink-0 gap-1 border-b border-line px-2 py-1.5">
            {tabs.map(([id, name]) => (
              <button key={id} role="tab" aria-selected={tab === id} type="button" onClick={() => setTab(id)} className={clsx("rounded px-3 py-1 text-xs", tab === id ? "bg-hover text-accent" : "text-muted hover:text-fg")}>
                {name}
              </button>
            ))}
          </div>
        )}

        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3 text-sm">
          {tab === "style" && (
            <div className="space-y-4">
              {caps.line && (
                <section aria-label="Line" className="space-y-0.5">
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-muted">Line</h3>
                  <Row label="Colour">
                    <ColorButton label="Line colour" color={s.lineColor} opacity={s.lineOpacity} onChange={(c) => setStyle({ lineColor: c }, "line")} onOpacity={(o) => setStyle({ lineOpacity: o }, "line")} />
                    <span className="w-9 text-right text-xs tabular-nums text-muted">{Math.round(s.lineOpacity * 100)}%</span>
                  </Row>
                  <Row label="Thickness">
                    <input type="number" min={0.5} max={20} step={0.5} value={s.lineWidth} aria-label="Line thickness" onChange={(e) => setStyle({ lineWidth: Number(e.target.value) || 1 })} className={clsx(field, "w-20")} />
                    <span className="text-xs text-muted">px</span>
                  </Row>
                  <Row label="Style">
                    <select value={s.lineStyle} aria-label="Line style" onChange={(e) => setStyle({ lineStyle: e.target.value as typeof s.lineStyle })} className={clsx(field, "capitalize")}>
                      {LINE_STYLES.map((l) => <option key={l} value={l}>{l}</option>)}
                    </select>
                  </Row>
                  {caps.arrows && (
                    <>
                      <Check label="Start arrow" checked={s.startArrow} onChange={(v) => setStyle({ startArrow: v })} />
                      <Check label="End arrow" checked={s.endArrow} onChange={(v) => setStyle({ endArrow: v })} />
                    </>
                  )}
                  {caps.extend && (
                    <>
                      <Check label="Extend left" checked={s.extendLeft} onChange={(v) => setStyle({ extendLeft: v })} />
                      <Check label="Extend right" checked={s.extendRight} onChange={(v) => setStyle({ extendRight: v })} />
                    </>
                  )}
                </section>
              )}
              {caps.fill && (
                <section aria-label="Fill" className="space-y-0.5">
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-muted">Fill</h3>
                  <Check label="Fill" checked={s.fillEnabled} onChange={(v) => setStyle({ fillEnabled: v })} />
                  <Row label="Colour">
                    <ColorButton label="Fill colour" color={s.fillColor} opacity={s.fillOpacity} onChange={(c) => setStyle({ fillColor: c }, "fill")} onOpacity={(o) => setStyle({ fillOpacity: o }, "fill")} />
                    <span className="w-9 text-right text-xs tabular-nums text-muted">{Math.round(s.fillOpacity * 100)}%</span>
                  </Row>
                  <Check label="Border" checked={s.borderEnabled} onChange={(v) => setStyle({ borderEnabled: v })} />
                </section>
              )}
              {caps.text && (
                <section aria-label="Text" className="space-y-0.5">
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-muted">Text</h3>
                  <Row label="Colour">
                    <ColorButton label="Text colour" color={s.textColor} opacity={s.textOpacity} onChange={(c) => setStyle({ textColor: c }, "text")} onOpacity={(o) => setStyle({ textOpacity: o }, "text")} />
                  </Row>
                  <Row label="Size">
                    <input type="number" min={6} max={96} value={s.fontSize} aria-label="Font size" onChange={(e) => setStyle({ fontSize: Number(e.target.value) || 12 })} className={clsx(field, "w-20")} />
                  </Row>
                  <Row label="Font">
                    <select value={s.fontFamily} aria-label="Font" onChange={(e) => setStyle({ fontFamily: e.target.value })} className={field}>
                      {FONT_FAMILIES.map((f) => <option key={f.label} value={f.value}>{f.label}</option>)}
                    </select>
                  </Row>
                  <div className="flex gap-1.5 py-1">
                    {([["bold", "B", "font-bold"], ["italic", "I", "italic"], ["underline", "U", "underline"]] as const).map(([key, glyph, cls]) => (
                      <button key={key} type="button" aria-pressed={s[key]} aria-label={key} onClick={() => setStyle({ [key]: !s[key] })} className={clsx("h-8 w-8 rounded border border-line text-sm", cls, s[key] ? "bg-hover text-accent" : "text-fg hover:bg-hover")}>
                        {glyph}
                      </button>
                    ))}
                    <select value={s.textAlign} aria-label="Alignment" onChange={(e) => setStyle({ textAlign: e.target.value as typeof s.textAlign })} className={clsx(field, "ml-auto capitalize")}>
                      {["left", "center", "right"].map((a) => <option key={a} value={a}>{a}</option>)}
                    </select>
                  </div>
                  <Check label="Background" checked={s.bgEnabled} onChange={(v) => setStyle({ bgEnabled: v })} />
                  <Row label="Background colour">
                    <ColorButton label="Background colour" color={s.bgColor} opacity={s.bgOpacity} onChange={(c) => setStyle({ bgColor: c, bgEnabled: true }, "bg")} onOpacity={(o) => setStyle({ bgOpacity: o, bgEnabled: true }, "bg")} />
                  </Row>
                  <Row label="Padding">
                    <input type="number" min={0} max={40} value={s.padding} aria-label="Padding" onChange={(e) => setStyle({ padding: Number(e.target.value) || 0 })} className={clsx(field, "w-20")} />
                  </Row>
                </section>
              )}
              {!caps.line && !caps.fill && !caps.text && <p className="text-muted">This drawing has no style settings.</p>}
            </div>
          )}

          {tab === "options" && single && tool && <Options drawing={first} defs={tool.options ?? []} />}
          {tab === "coordinates" && single && <Coordinates drawing={first} />}
          {tab === "templates" && single && <Templates drawing={first} />}
        </div>
        <span className="sr-only">{tools.length}</span>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ options */

function Options({ drawing, defs }: { drawing: Drawing; defs: OptionDef[] }) {
  const dispatch = useAppDispatch();
  const tool = getTool(drawing.tool);
  if (!tool) return null;
  /** Validates through the tool, so numbers are clamped and selects stay valid. */
  const set = (key: string, value: unknown) => {
    const props = tool.sanitizeProps({ ...drawing.props, [key]: value }) as Record<string, unknown>;
    dispatch(updateDrawing({ id: drawing.id, patch: { props }, label: "Change options", coalesce: `opt:${key}` }));
  };
  const value = (key: string) => (tool.sanitizeProps(drawing.props) as Record<string, unknown>)[key];

  return (
    <div className="space-y-1">
      {defs.map((def) => {
        const v = value(def.key);
        switch (def.type) {
          case "boolean":
            return <Check key={def.key} label={def.label} checked={!!v} onChange={(x) => set(def.key, x)} />;
          case "number":
            return (
              <Row key={def.key} label={def.label}>
                <input type="number" min={def.min} max={def.max} step={def.step ?? 1} value={Number(v)} aria-label={def.label} onChange={(e) => set(def.key, Number(e.target.value))} className={clsx(field, "w-24")} />
              </Row>
            );
          case "select":
            return (
              <Row key={def.key} label={def.label}>
                <select value={String(v)} aria-label={def.label} onChange={(e) => set(def.key, e.target.value)} className={field}>
                  {def.choices.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
                </select>
              </Row>
            );
          case "text":
            return (
              <label key={def.key} className="block space-y-1 py-1">
                <span className="text-muted">{def.label}</span>
                {def.multiline ? (
                  <textarea value={String(v)} rows={3} onChange={(e) => set(def.key, e.target.value)} className="w-full rounded border border-line bg-transparent px-2 py-1 text-sm text-fg" />
                ) : (
                  <input value={String(v)} onChange={(e) => set(def.key, e.target.value)} className={clsx(field, "w-full")} />
                )}
              </label>
            );
          case "color":
            return (
              <Row key={def.key} label={def.label}>
                <ColorButton label={def.label} color={String(v)} onChange={(c) => set(def.key, c)} />
              </Row>
            );
          case "levels":
            return <LevelsEditor key={def.key} levels={v as FibLevel[]} defaults={tool.defaultProps[def.key] as FibLevel[]} onChange={(l) => set(def.key, l)} />;
        }
      })}
    </div>
  );
}

/** Add, remove, edit, recolour and hide Fibonacci levels (Spec §2.5). */
function LevelsEditor({ levels, defaults, onChange }: { levels: FibLevel[]; defaults: FibLevel[]; onChange: (l: FibLevel[]) => void }) {
  const patch = (i: number, p: Partial<FibLevel>) => onChange(levels.map((l, j) => (j === i ? { ...l, ...p } : l)));
  return (
    <section aria-label="Levels" className="space-y-1 py-1">
      <div className="flex items-center justify-between">
        <h3 className="text-xs font-semibold uppercase tracking-wide text-muted">Levels</h3>
        <div className="flex gap-1">
          <button type="button" className="rounded px-2 py-1 text-xs text-muted hover:bg-hover hover:text-fg" onClick={() => onChange(defaults.map((l) => ({ ...l })))}>Reset</button>
          <button type="button" className="flex items-center gap-0.5 rounded px-2 py-1 text-xs text-accent hover:bg-hover" onClick={() => onChange([...levels, { value: 0.5, color: "#787b86", visible: true }])}>
            <MdAdd size={14} /> Add level
          </button>
        </div>
      </div>
      <ul className="space-y-1">
        {levels.map((l, i) => (
          <li key={i} className="flex items-center gap-2">
            <input type="checkbox" aria-label={`Show level ${l.value}`} checked={l.visible} onChange={(e) => patch(i, { visible: e.target.checked })} className="h-4 w-4 accent-[var(--color-accent)]" />
            <input type="number" step={0.001} aria-label={`Level ${i + 1} value`} value={l.value} onChange={(e) => patch(i, { value: Number(e.target.value) })} className={clsx(field, "w-24")} />
            <ColorButton label={`Level ${l.value} colour`} color={l.color} onChange={(c) => patch(i, { color: c })} />
            <button type="button" aria-label={`Remove level ${l.value}`} className="ml-auto rounded p-1.5 text-muted hover:bg-hover hover:text-down" onClick={() => onChange(levels.filter((_, j) => j !== i))}>
              <MdDelete size={16} />
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

/* ------------------------------------------------------------------ coordinates */

const toInput = (t: number) => new Date(t * 1000).toISOString().slice(0, 16);
const fromInput = (v: string) => Date.parse(`${v}:00Z`) / 1000;

function Coordinates({ drawing }: { drawing: Drawing }) {
  const dispatch = useAppDispatch();
  const tool = getTool(drawing.tool);
  const change = (i: number, p: Partial<Anchor>) => {
    let anchors = drawing.anchors.map((a, j) => (j === i ? { ...a, ...p } : a));
    if (tool?.normalize) anchors = tool.normalize(anchors, i);
    dispatch(updateDrawing({ id: drawing.id, patch: { anchors }, label: "Edit coordinates", coalesce: `anchor${i}` }));
  };
  if (drawing.anchors.length > 20) return <p className="text-muted">{drawing.anchors.length} points (freehand drawings are moved on the chart).</p>;
  return (
    <ul className="space-y-2">
      {drawing.anchors.map((a, i) => (
        <li key={i} className="flex items-center gap-2">
          <span className="w-5 text-xs text-muted">{i + 1}</span>
          <input type="datetime-local" aria-label={`Point ${i + 1} time (UTC)`} value={toInput(a.time)} onChange={(e) => Number.isFinite(fromInput(e.target.value)) && change(i, { time: fromInput(e.target.value) })} className={clsx(field, "min-w-0 flex-1")} />
          <input type="number" aria-label={`Point ${i + 1} price`} step="any" value={a.price} onChange={(e) => Number.isFinite(Number(e.target.value)) && e.target.value !== "" && change(i, { price: Number(e.target.value) })} className={clsx(field, "w-28")} />
        </li>
      ))}
      <li className="text-xs text-muted">Times are UTC.</li>
    </ul>
  );
}

/* ------------------------------------------------------------------ templates */

function Templates({ drawing }: { drawing: Drawing }) {
  const dispatch = useAppDispatch();
  const templates = useAppSelector((s) => s.drawingPrefs.templates.filter((t) => t.toolId === drawing.tool));
  const [name, setName] = useState("");
  return (
    <div className="space-y-3">
      <div className="flex gap-2">
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Template name" aria-label="Template name" className={clsx(field, "min-w-0 flex-1")} />
        <button
          type="button"
          disabled={!name.trim()}
          onClick={() => {
            dispatch(saveTemplate({ name: name.trim(), toolId: drawing.tool, style: drawing.style, props: drawing.props }));
            setName("");
          }}
          className="rounded bg-accent px-3 text-sm font-medium text-on-accent disabled:opacity-40"
        >
          Save
        </button>
      </div>
      {templates.length === 0 ? (
        <p className="text-muted">Save this drawing&apos;s look as a template, then apply it to other drawings of the same tool.</p>
      ) : (
        <ul className="space-y-1">
          {templates.map((t) => (
            <li key={t.id} className="flex items-center gap-2 rounded border border-line px-2 py-1.5">
              <span className="min-w-0 flex-1 truncate">{t.name}</span>
              <button type="button" className="rounded px-2 py-1 text-xs text-accent hover:bg-hover" onClick={() => dispatch(updateDrawing({ id: drawing.id, patch: { style: t.style, props: t.props }, label: `Apply ${t.name}` }))}>
                Apply
              </button>
              <button type="button" aria-label={`Delete template ${t.name}`} className="rounded p-1 text-muted hover:bg-hover hover:text-down" onClick={() => dispatch(deleteTemplate(t.id))}>
                <MdDelete size={15} />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
