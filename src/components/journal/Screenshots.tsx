"use client";

import { nanoid } from "@reduxjs/toolkit";
import clsx from "clsx";
import { useRef, useState } from "react";
import { MdCompare, MdDeleteOutline, MdUpload } from "react-icons/md";
import { errorMessage } from "@/lib/backtesting/useTrading";
import {
  deleteScreenshot,
  screenshotUrl,
  updateScreenshot,
  uploadScreenshot,
  type Annotation,
  type AnnotationType,
  type Screenshot,
  type Stage,
} from "@/lib/api/journal";
import { button, Field, input, Modal, primary } from "./ui";

export const STAGES: { id: Stage; label: string }[] = [
  { id: "before", label: "Before entry" },
  { id: "entry", label: "Entry" },
  { id: "during", label: "During" },
  { id: "exit", label: "Exit" },
  { id: "review", label: "Post-trade" },
  { id: "general", label: "General" },
];

export const ANNOTATIONS: { id: AnnotationType; label: string; token: string }[] = [
  { id: "entry_zone", label: "Entry zone", token: "--color-chart-entry" },
  { id: "stop_zone", label: "Stop-loss zone", token: "--color-chart-stop" },
  { id: "target_zone", label: "Take-profit zone", token: "--color-chart-target" },
  { id: "liquidity_sweep", label: "Liquidity sweep", token: "--color-chart-order" },
  { id: "break_of_structure", label: "Break of structure", token: "--color-accent" },
  { id: "fair_value_gap", label: "Fair value gap", token: "--color-chart-order" },
  { id: "support_resistance", label: "Support / resistance", token: "--color-warning" },
  { id: "market_structure", label: "Market structure", token: "--color-accent" },
  { id: "session_high_low", label: "Session high / low", token: "--color-warning" },
  { id: "note", label: "Note", token: "--color-fg" },
];

const colorOf = (a: Annotation) => `var(${ANNOTATIONS.find((x) => x.id === a.type)?.token ?? "--color-accent"})`;
const stageLabel = (s: Stage) => STAGES.find((x) => x.id === s)?.label ?? s;

/** A picture with its annotations drawn over it (boxes in 0-1 of the picture). */
function Annotated({ shot, annotations, className, onDraw }: {
  shot: Screenshot; annotations: Annotation[]; className?: string; onDraw?: (box: { x: number; y: number; w: number; h: number }) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<{ x0: number; y0: number; x: number; y: number } | null>(null);
  const at = (e: React.PointerEvent) => {
    const r = box.current!.getBoundingClientRect();
    return { x: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), y: Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)) };
  };
  return (
    <div
      ref={box}
      className={clsx("relative select-none", onDraw && "cursor-crosshair touch-none", className)}
      onPointerDown={(e) => {
        if (!onDraw) return;
        const p = at(e);
        e.currentTarget.setPointerCapture(e.pointerId);
        setDrag({ x0: p.x, y0: p.y, x: p.x, y: p.y });
      }}
      onPointerMove={(e) => drag && setDrag({ ...drag, ...at(e) })}
      onPointerUp={() => {
        if (!drag || !onDraw) return;
        const x = Math.min(drag.x0, drag.x);
        const y = Math.min(drag.y0, drag.y);
        const w = Math.abs(drag.x - drag.x0);
        const h = Math.abs(drag.y - drag.y0);
        setDrag(null);
        onDraw({ x, y, w: Math.max(w, 0.01), h: Math.max(h, 0.01) });
      }}
    >
      {/* eslint-disable-next-line @next/next/no-img-element -- a private picture served by the API */}
      <img src={screenshotUrl(shot)} alt={shot.description || `Chart ${stageLabel(shot.stage)}`} className="block w-full" draggable={false} />
      <svg className="pointer-events-none absolute inset-0 h-full w-full" viewBox="0 0 100 100" preserveAspectRatio="none">
        {annotations.map((a) => (
          <rect key={a.id} x={a.x * 100} y={a.y * 100} width={a.w * 100} height={a.h * 100} style={{ fill: colorOf(a), stroke: colorOf(a) }}
                fillOpacity={0.15} strokeWidth={0.4} vectorEffect="non-scaling-stroke" />
        ))}
        {drag && (
          <rect x={Math.min(drag.x0, drag.x) * 100} y={Math.min(drag.y0, drag.y) * 100} width={Math.abs(drag.x - drag.x0) * 100}
                height={Math.abs(drag.y - drag.y0) * 100} className="fill-accent/10 stroke-accent" strokeWidth={0.4} vectorEffect="non-scaling-stroke" />
        )}
      </svg>
      {annotations.map((a) =>
        a.label ? (
          <span key={`l${a.id}`} className="pointer-events-none absolute rounded bg-panel/80 px-1 text-[10px] text-fg"
                style={{ left: `${a.x * 100}%`, top: `${a.y * 100}%`, color: colorOf(a) }}>
            {a.label}
          </span>
        ) : null,
      )}
    </div>
  );
}

function Viewer({ shot, onClose, onSaved, onDeleted, readOnly }: {
  shot: Screenshot; onClose: () => void; onSaved: (s: Screenshot) => void; onDeleted: () => void; readOnly?: boolean;
}) {
  const [annotations, setAnnotations] = useState(shot.annotations);
  const [type, setType] = useState<AnnotationType>("entry_zone");
  const [label, setLabel] = useState("");
  const [description, setDescription] = useState(shot.description);
  const [stage, setStage] = useState<Stage>(shot.stage);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const save = async () => {
    setSaving(true);
    try {
      onSaved(await updateScreenshot(shot.id, { annotations, description, stage }));
      onClose();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setSaving(false);
    }
  };
  const remove = async () => {
    if (!window.confirm("Delete this screenshot?")) return;
    try {
      await deleteScreenshot(shot.id);
      onDeleted();
      onClose();
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  return (
    <Modal title={`${stageLabel(shot.stage)} screenshot`} onClose={onClose} wide>
      <div className="flex flex-col gap-3 lg:flex-row">
        <div className="min-w-0 flex-1">
          <Annotated shot={shot} annotations={annotations} className="rounded border border-line"
                     onDraw={readOnly ? undefined : (b) => setAnnotations((list) => [...list, { id: nanoid(), type, label, color: "", ...b }])} />
          {!readOnly && <p className="mt-1 text-[11px] text-muted">Drag on the picture to mark a zone of the chosen type.</p>}
        </div>
        <div className="flex w-full shrink-0 flex-col gap-2 lg:w-64">
          {!readOnly && (
            <>
              <Field label="Mark">
                <select value={type} onChange={(e) => setType(e.target.value as AnnotationType)} className={input}>
                  {ANNOTATIONS.map((a) => (
                    <option key={a.id} value={a.id}>{a.label}</option>
                  ))}
                </select>
              </Field>
              <Field label="Label (optional)">
                <input value={label} maxLength={200} onChange={(e) => setLabel(e.target.value)} className={input} />
              </Field>
            </>
          )}
          <ul className="flex flex-col gap-1 text-xs">
            {annotations.map((a) => (
              <li key={a.id} className="flex items-center gap-2">
                <span className="h-3 w-3 shrink-0 rounded-sm" style={{ background: colorOf(a) }} />
                <span className="truncate text-fg">{ANNOTATIONS.find((x) => x.id === a.type)?.label}{a.label ? `: ${a.label}` : ""}</span>
                {!readOnly && (
                  <button type="button" aria-label="Remove mark" onClick={() => setAnnotations((l) => l.filter((x) => x.id !== a.id))}
                          className="ml-auto text-muted hover:text-danger"><MdDeleteOutline size={15} /></button>
                )}
              </li>
            ))}
          </ul>
          <Field label="Stage">
            <select value={stage} disabled={readOnly} onChange={(e) => setStage(e.target.value as Stage)} className={input}>
              {STAGES.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
            </select>
          </Field>
          <Field label="Description">
            <textarea value={description} disabled={readOnly} maxLength={500} rows={3} onChange={(e) => setDescription(e.target.value)}
                      className="rounded border border-line bg-surface p-1.5 text-sm text-fg" />
          </Field>
          {error && <p className="text-xs text-danger">{error}</p>}
          {!readOnly && (
            <div className="flex gap-2">
              <button type="button" disabled={saving} onClick={() => void save()} className={primary}>{saving ? "Saving…" : "Save"}</button>
              <button type="button" onClick={() => void remove()} className={clsx(button, "ml-auto text-danger")}>Delete</button>
            </div>
          )}
        </div>
      </div>
    </Modal>
  );
}

/**
 * Screenshots of a trade or a backtest session: thumbnails, a viewer with annotations, upload from the
 * device, and before/after comparison. `meta` is attached to uploads (trade, session, ...).
 */
export default function Screenshots({ shots, onChange, meta, readOnly }: {
  shots: Screenshot[]; onChange: (shots: Screenshot[]) => void; meta: Parameters<typeof uploadScreenshot>[1]; readOnly?: boolean;
}) {
  const [open, setOpen] = useState<Screenshot | null>(null);
  const [compare, setCompare] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const file = useRef<HTMLInputElement>(null);

  const upload = async (f: File | undefined) => {
    if (!f) return;
    setUploading(true);
    setError(null);
    try {
      const shot = await uploadScreenshot(f, { stage: "general", ...meta });
      onChange([...shots, shot]);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setUploading(false);
      if (file.current) file.current.value = "";
    }
  };

  const before = shots.find((s) => s.stage === "before" || s.stage === "entry");
  const after = [...shots].reverse().find((s) => s.stage === "exit" || s.stage === "review");

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center gap-2">
        {!readOnly && (
          <>
            <input ref={file} type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={(e) => void upload(e.target.files?.[0])} />
            <button type="button" disabled={uploading} onClick={() => file.current?.click()} className={clsx(button, "flex items-center gap-1")}>
              <MdUpload size={14} /> {uploading ? "Uploading…" : "Upload"}
            </button>
          </>
        )}
        {before && after && (
          <button type="button" aria-pressed={compare} onClick={() => setCompare((c) => !c)} className={clsx(button, "flex items-center gap-1")}>
            <MdCompare size={14} /> Before / after
          </button>
        )}
      </div>
      {error && <p className="text-xs text-danger">{error}</p>}
      {compare && before && after ? (
        <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
          {[before, after].map((s) => (
            <figure key={s.id}>
              <Annotated shot={s} annotations={s.annotations} className="rounded border border-line" />
              <figcaption className="text-[11px] text-muted">{stageLabel(s.stage)}{s.description ? ` · ${s.description}` : ""}</figcaption>
            </figure>
          ))}
        </div>
      ) : shots.length ? (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
          {shots.map((s) => (
            <button key={s.id} type="button" onClick={() => setOpen(s)} className="group overflow-hidden rounded border border-line text-left hover:border-accent">
              <Annotated shot={s} annotations={s.annotations} />
              <span className="block truncate px-1.5 py-0.5 text-[11px] text-muted">
                {stageLabel(s.stage)}{s.annotations.length ? ` · ${s.annotations.length} marks` : ""}
              </span>
            </button>
          ))}
        </div>
      ) : (
        <p className="text-xs text-muted">No screenshots yet.</p>
      )}
      {open && (
        <Viewer
          shot={open}
          readOnly={readOnly}
          onClose={() => setOpen(null)}
          onSaved={(s) => onChange(shots.map((x) => (x.id === s.id ? s : x)))}
          onDeleted={() => onChange(shots.filter((x) => x.id !== open.id))}
        />
      )}
    </div>
  );
}
