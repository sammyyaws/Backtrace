"use client";

import clsx from "clsx";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { MdArrowBack, MdArrowForward, MdClose } from "react-icons/md";
import {
  BASIC_COLORS, EXTENDED_COLORS, hexToRgb, hslToRgb, hsvToRgb, isHex, normalizeHex, parseColorText, rgbToHex, rgbToHsl, rgbToHsv, type Hsv,
} from "@/lib/drawing/colors";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { addCustomColor, colorUsed, moveCustomColor, removeCustomColor, setDefaultColor } from "@/store/slices/drawingPrefsSlice";
import { DEFAULT_DRAWING_COLOR } from "@/lib/drawing/style";

/**
 * The one shared colour palette and picker (Drawing Tools Spec §3). Every drawing control that needs
 * a colour uses <ColorButton> (a swatch that opens this picker), so the palette, recent colours and
 * saved colours are the same everywhere.
 */

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Checkerboard shown behind translucent swatches. */
const CHECKER = "repeating-conic-gradient(#8884 0% 25%, transparent 0% 50%) 50% / 8px 8px";

function Swatch({ color, selected, onClick, title, size = "h-5 w-5" }: { color: string; selected?: boolean; onClick?: () => void; title?: string; size?: string }) {
  return (
    <button
      type="button"
      title={title ?? color}
      aria-label={title ?? color}
      onClick={onClick}
      className={clsx("shrink-0 rounded border", size, selected ? "border-accent ring-1 ring-accent" : "border-line hover:border-muted")}
      style={{ background: color }}
    />
  );
}

/** Saturation/value square plus hue slider (the "visual" way to pick, §3.3.1). */
function VisualPicker({ hsv, onChange, onCommit }: { hsv: Hsv; onChange: (h: Hsv) => void; onCommit: () => void }) {
  const areaRef = useRef<HTMLDivElement>(null);

  const drag = (e: ReactPointerEvent, apply: (x: number, y: number) => void) => {
    const target = e.currentTarget as HTMLElement;
    target.setPointerCapture(e.pointerId);
    const move = (ev: { clientX: number; clientY: number }) => {
      const r = target.getBoundingClientRect();
      apply(clamp((ev.clientX - r.left) / r.width, 0, 1), clamp((ev.clientY - r.top) / r.height, 0, 1));
    };
    move(e);
    const onMove = (ev: PointerEvent) => move(ev);
    const onUp = () => {
      target.removeEventListener("pointermove", onMove);
      target.removeEventListener("pointerup", onUp);
      target.removeEventListener("pointercancel", onUp);
      onCommit();
    };
    target.addEventListener("pointermove", onMove);
    target.addEventListener("pointerup", onUp);
    target.addEventListener("pointercancel", onUp);
  };

  return (
    <div className="space-y-2">
      <div
        ref={areaRef}
        role="slider"
        aria-label="Saturation and brightness"
        aria-valuenow={Math.round(hsv.s * 100)}
        aria-valuetext={`Saturation ${Math.round(hsv.s * 100)}%, brightness ${Math.round(hsv.v * 100)}%`}
        tabIndex={0}
        className="relative h-32 w-full cursor-crosshair touch-none rounded"
        style={{ background: `linear-gradient(to top, #000, transparent), linear-gradient(to right, #fff, hsl(${hsv.h}, 100%, 50%))` }}
        onPointerDown={(e) => drag(e, (x, y) => onChange({ ...hsv, s: x, v: 1 - y }))}
        onKeyDown={(e) => {
          const step = e.shiftKey ? 0.1 : 0.02;
          if (e.key === "ArrowLeft") onChange({ ...hsv, s: clamp(hsv.s - step, 0, 1) });
          else if (e.key === "ArrowRight") onChange({ ...hsv, s: clamp(hsv.s + step, 0, 1) });
          else if (e.key === "ArrowUp") onChange({ ...hsv, v: clamp(hsv.v + step, 0, 1) });
          else if (e.key === "ArrowDown") onChange({ ...hsv, v: clamp(hsv.v - step, 0, 1) });
          else return;
          e.preventDefault();
        }}
      >
        <span
          className="pointer-events-none absolute h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow ring-1 ring-black/40"
          style={{ left: `${hsv.s * 100}%`, top: `${(1 - hsv.v) * 100}%` }}
        />
      </div>
      <div
        role="slider"
        aria-label="Hue"
        aria-valuemin={0}
        aria-valuemax={360}
        aria-valuenow={Math.round(hsv.h)}
        tabIndex={0}
        className="relative h-3 w-full cursor-pointer touch-none rounded"
        style={{ background: "linear-gradient(to right, #f00, #ff0, #0f0, #0ff, #00f, #f0f, #f00)" }}
        onPointerDown={(e) => drag(e, (x) => onChange({ ...hsv, h: x * 360 }))}
        onKeyDown={(e) => {
          if (e.key === "ArrowLeft") onChange({ ...hsv, h: (hsv.h + 358) % 360 });
          else if (e.key === "ArrowRight") onChange({ ...hsv, h: (hsv.h + 2) % 360 });
          else return;
          e.preventDefault();
        }}
      >
        <span className="pointer-events-none absolute top-1/2 h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow ring-1 ring-black/40" style={{ left: `${(hsv.h / 360) * 100}%`, background: `hsl(${hsv.h},100%,50%)` }} />
      </div>
    </div>
  );
}

/** A small number input that commits on Enter/blur and re-syncs when the colour changes elsewhere. */
function NumField({ label, value, min, max, onCommit }: { label: string; value: number; min: number; max: number; onCommit: (v: number) => void }) {
  const [text, setText] = useState(String(value));
  // Re-sync when the colour changes elsewhere (derived during render, not in an effect).
  const [seen, setSeen] = useState(value);
  if (seen !== value) {
    setSeen(value);
    setText(String(value));
  }
  const commit = () => {
    const n = Number(text);
    if (Number.isFinite(n)) onCommit(clamp(Math.round(n), min, max));
    else setText(String(value));
  };
  return (
    <label className="flex flex-1 flex-col items-center gap-0.5 text-[10px] uppercase text-muted">
      {label}
      <input
        inputMode="numeric"
        value={text}
        aria-label={label}
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => e.key === "Enter" && commit()}
        className="h-7 w-full rounded border border-line bg-transparent px-1 text-center text-xs normal-case text-fg"
      />
    </label>
  );
}

interface PickerProps {
  color: string;
  /** Pass to show the opacity slider. 0..1 */
  opacity?: number;
  onChange: (hex: string) => void;
  onOpacity?: (opacity: number) => void;
  /** Called when a colour choice is finished (pointer released, swatch clicked, Enter). */
  onCommit?: (hex: string) => void;
}

/** The picker panel: palette, saved colours, visual picker, HEX/RGB/HSL fields, opacity. */
export function ColorPicker({ color, opacity, onChange, onOpacity, onCommit }: PickerProps) {
  const dispatch = useAppDispatch();
  const { recentColors, customColors, defaultColor } = useAppSelector((s) => s.drawingPrefs);
  const current = isHex(color) ? color.toLowerCase() : DEFAULT_DRAWING_COLOR;

  // Hue and saturation are lost when converting grey/black back from hex, so keep HSV locally.
  const [hsv, setHsv] = useState<Hsv>(() => rgbToHsv(hexToRgb(current)));
  const [hexText, setHexText] = useState(current);
  const [seenColor, setSeenColor] = useState(current);
  if (seenColor !== current) {
    // The colour changed from outside (a swatch, an input): follow it, but keep our hue if it is the same colour.
    setSeenColor(current);
    setHexText(current);
    if (rgbToHex(hsvToRgb(hsv)) !== current) setHsv(rgbToHsv(hexToRgb(current)));
  }
  const [selectedCustom, setSelectedCustom] = useState<number | null>(null);

  const rgb = hexToRgb(current);
  const hsl = rgbToHsl(rgb);

  const commit = useCallback(
    (hex: string) => {
      dispatch(colorUsed(hex));
      onCommit?.(hex);
    },
    [dispatch, onCommit],
  );
  const setHex = (hex: string, done: boolean) => {
    onChange(hex);
    if (done) commit(hex);
  };
  const applyHsv = (next: Hsv) => {
    setHsv(next);
    onChange(rgbToHex(hsvToRgb(next)));
  };

  const readHex = () => {
    const parsed = parseColorText(hexText);
    if (parsed) {
      setHex(parsed.hex, true);
      if (parsed.opacity !== undefined) onOpacity?.(parsed.opacity);
    } else setHexText(current);
  };

  const row = (items: { name: string; hex: string }[]) => (
    <div className="flex flex-wrap gap-1">
      {items.map((c) => (
        <Swatch key={c.hex + c.name} color={c.hex} title={c.name} selected={current === c.hex} onClick={() => setHex(c.hex, true)} />
      ))}
    </div>
  );

  return (
    <div className="w-full space-y-3 text-xs text-fg">
      <section aria-label="Basic colours" className="space-y-1">
        <h3 className="text-[10px] font-semibold uppercase tracking-wide text-muted">Basic</h3>
        {row(BASIC_COLORS)}
      </section>
      <section aria-label="Extended colours" className="space-y-1">
        <h3 className="text-[10px] font-semibold uppercase tracking-wide text-muted">Extended</h3>
        {row(EXTENDED_COLORS)}
      </section>

      {recentColors.length > 0 && (
        <section aria-label="Recent colours" className="space-y-1">
          <h3 className="text-[10px] font-semibold uppercase tracking-wide text-muted">Recent</h3>
          <div className="flex flex-wrap gap-1">
            {recentColors.map((c) => (
              <Swatch key={c} color={c} selected={current === c} onClick={() => setHex(c, true)} />
            ))}
          </div>
        </section>
      )}

      <section aria-label="Saved colours" className="space-y-1">
        <div className="flex items-center justify-between">
          <h3 className="text-[10px] font-semibold uppercase tracking-wide text-muted">Saved</h3>
          <button
            type="button"
            className="rounded px-1.5 py-0.5 text-[11px] text-accent hover:bg-hover disabled:text-muted"
            disabled={customColors.includes(current)}
            onClick={() => dispatch(addCustomColor(current))}
          >
            + Save this colour
          </button>
        </div>
        {customColors.length === 0 ? (
          <p className="text-[11px] text-muted">Save colours here to reuse them in every drawing tool.</p>
        ) : (
          <>
            <div className="flex flex-wrap gap-1">
              {customColors.map((c, i) => (
                <Swatch
                  key={c}
                  color={c}
                  selected={selectedCustom === i}
                  onClick={() => {
                    setSelectedCustom(i);
                    setHex(c, true);
                  }}
                />
              ))}
            </div>
            {selectedCustom !== null && customColors[selectedCustom] && (
              <div className="flex items-center gap-1 text-[11px] text-muted">
                <button type="button" aria-label="Move left" disabled={selectedCustom === 0} className="rounded p-0.5 hover:bg-hover disabled:opacity-30" onClick={() => { dispatch(moveCustomColor({ from: selectedCustom, to: selectedCustom - 1 })); setSelectedCustom(selectedCustom - 1); }}>
                  <MdArrowBack size={14} />
                </button>
                <button type="button" aria-label="Move right" disabled={selectedCustom >= customColors.length - 1} className="rounded p-0.5 hover:bg-hover disabled:opacity-30" onClick={() => { dispatch(moveCustomColor({ from: selectedCustom, to: selectedCustom + 1 })); setSelectedCustom(selectedCustom + 1); }}>
                  <MdArrowForward size={14} />
                </button>
                <button type="button" className="ml-auto flex items-center gap-0.5 rounded px-1 py-0.5 hover:bg-hover hover:text-down" onClick={() => { dispatch(removeCustomColor(customColors[selectedCustom])); setSelectedCustom(null); }}>
                  <MdClose size={13} /> Remove
                </button>
              </div>
            )}
          </>
        )}
      </section>

      <VisualPicker hsv={hsv} onChange={applyHsv} onCommit={() => commit(rgbToHex(hsvToRgb(hsv)))} />

      <div className="space-y-2">
        <div className="flex items-end gap-2">
          <label className="flex flex-[1.4] flex-col gap-0.5 text-[10px] uppercase text-muted">
            Hex
            <input
              value={hexText}
              aria-label="Hex colour"
              spellCheck={false}
              onChange={(e) => setHexText(e.target.value)}
              onBlur={readHex}
              onKeyDown={(e) => e.key === "Enter" && readHex()}
              className="h-7 w-full rounded border border-line bg-transparent px-1.5 font-mono text-xs normal-case text-fg"
            />
          </label>
          <div className="h-7 w-10 shrink-0 rounded border border-line" style={{ background: `linear-gradient(${current},${current}), ${CHECKER}`, opacity: opacity ?? 1 }} aria-hidden />
        </div>
        <div className="flex gap-1.5" role="group" aria-label="RGB">
          <NumField label="R" value={rgb.r} min={0} max={255} onCommit={(r) => setHex(rgbToHex({ ...rgb, r }), true)} />
          <NumField label="G" value={rgb.g} min={0} max={255} onCommit={(g) => setHex(rgbToHex({ ...rgb, g }), true)} />
          <NumField label="B" value={rgb.b} min={0} max={255} onCommit={(b) => setHex(rgbToHex({ ...rgb, b }), true)} />
        </div>
        <div className="flex gap-1.5" role="group" aria-label="HSL">
          <NumField label="H°" value={Math.round(hsl.h)} min={0} max={360} onCommit={(h) => setHex(rgbToHex(hslToRgb({ ...hsl, h })), true)} />
          <NumField label="S%" value={Math.round(hsl.s)} min={0} max={100} onCommit={(s) => setHex(rgbToHex(hslToRgb({ ...hsl, s })), true)} />
          <NumField label="L%" value={Math.round(hsl.l)} min={0} max={100} onCommit={(l) => setHex(rgbToHex(hslToRgb({ ...hsl, l })), true)} />
        </div>
      </div>

      {opacity !== undefined && onOpacity && (
        <label className="flex items-center gap-2">
          <span className="w-14 text-[10px] uppercase text-muted">Opacity</span>
          <input type="range" min={0} max={100} value={Math.round(opacity * 100)} aria-label="Opacity" onChange={(e) => onOpacity(Number(e.target.value) / 100)} className="min-w-0 flex-1" />
          <span className="w-9 text-right tabular-nums">{Math.round(opacity * 100)}%</span>
        </label>
      )}

      <button
        type="button"
        onClick={() => dispatch(setDefaultColor(defaultColor === current ? null : current))}
        className="w-full rounded border border-line px-2 py-1 text-left text-[11px] hover:bg-hover"
      >
        {defaultColor === current ? "Default for new drawings (click to reset)" : "Use as default colour for new drawings"}
      </button>
    </div>
  );
}

interface ButtonProps extends PickerProps {
  label: string;
  className?: string;
  /** Show a thin "A" or pen glyph inside the swatch. */
  children?: React.ReactNode;
}

/** A swatch button that opens the shared picker in a popover (a bottom sheet on phones). */
export function ColorButton({ label, color, opacity, onChange, onOpacity, onCommit, className, children }: ButtonProps) {
  const [open, setOpen] = useState(false);
  const btnRef = useRef<HTMLButtonElement>(null);
  const popRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  const safe = isHex(color) ? color : DEFAULT_DRAWING_COLOR;

  // Place the popover next to the button, kept inside the window.
  useLayoutEffect(() => {
    if (!open || !btnRef.current) return;
    const b = btnRef.current.getBoundingClientRect();
    const w = 272;
    const h = popRef.current?.offsetHeight ?? 520;
    const left = clamp(b.left, 8, window.innerWidth - w - 8);
    const below = b.bottom + 6;
    const top = below + h > window.innerHeight - 8 ? Math.max(8, b.top - h - 6) : below;
    setPos({ left, top });
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node;
      if (!popRef.current?.contains(t) && !btnRef.current?.contains(t)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const swatchBg = useMemo(() => `linear-gradient(${safe},${safe}), ${CHECKER}`, [safe]);

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        title={label}
        aria-label={label}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className={clsx("relative flex h-7 w-7 shrink-0 items-center justify-center rounded border border-line hover:border-muted max-md:h-9 max-md:w-9", open && "border-accent", className)}
      >
        <span className="absolute inset-1 rounded-sm" style={{ background: swatchBg, opacity: opacity ?? 1 }} />
        {children && <span className="relative text-[11px] font-bold mix-blend-difference text-white">{children}</span>}
      </button>
      {open && (
        <div
          ref={popRef}
          role="dialog"
          aria-label={label}
          style={pos ? { left: pos.left, top: pos.top } : { visibility: "hidden" }}
          className={clsx(
            "fixed z-50 max-h-[calc(100dvh-1rem)] w-[17rem] overflow-y-auto rounded-lg border border-line bg-raised p-3 shadow-2xl",
            "max-md:!inset-x-0 max-md:!bottom-0 max-md:!top-auto max-md:w-full max-md:max-h-[80dvh] max-md:rounded-b-none",
          )}
        >
          <div className="mb-2 flex items-center justify-between md:hidden">
            <span className="text-sm font-semibold">{label}</span>
            <button type="button" aria-label="Close" className="rounded p-1 hover:bg-hover" onClick={() => setOpen(false)}>
              <MdClose size={18} />
            </button>
          </div>
          <ColorPicker color={safe} opacity={opacity} onChange={onChange} onOpacity={onOpacity} onCommit={onCommit} />
        </div>
      )}
    </>
  );
}

// Exported for tests and reuse.
export { normalizeHex };
