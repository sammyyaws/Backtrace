"use client";

import ChartLibraryCredit from "@/components/brand/ChartLibraryCredit";
import clsx from "clsx";
import { useEffect, useState, type ReactNode } from "react";
import { MdClose, MdSettings } from "react-icons/md";
import {
  BAR_SPACING_RANGE,
  COLOR_FIELDS,
  CROSSHAIR_STYLES,
  resolvePalette,
  type ColorKey,
  type CrosshairStyle,
} from "@/lib/appearance";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { THEMES, type Theme } from "@/config/theme";
import { resetAppearance, setColor, updateAppearance } from "@/store/slices/appearanceSlice";
import { setTheme } from "@/store/slices/uiSlice";
import ToolButton from "./ToolButton";

/** Chart settings dialog (SRS §3.1.1, §3.6). The colour list comes from COLOR_FIELDS in lib/appearance.ts. */
export default function ChartSettings() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <ToolButton label="Chart settings" onClick={() => setOpen(true)} active={open}>
        <MdSettings size={18} />
      </ToolButton>
      {open && <SettingsDialog onClose={() => setOpen(false)} />}
    </>
  );
}

function SettingsDialog({ onClose }: { onClose: () => void }) {
  const dispatch = useAppDispatch();
  const theme = useAppSelector((s) => s.ui.theme);
  const appearance = useAppSelector((s) => s.appearance);
  const palette = resolvePalette(theme, appearance);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  // Wick and border colours default to the candle colour when not customised.
  const colorOf = (key: ColorKey): string => {
    const fallback = key.endsWith("Up") ? palette.up : key.endsWith("Down") ? palette.down : "#000000";
    return palette[key] ?? fallback;
  };
  const fields = (group: "candles" | "canvas") =>
    COLOR_FIELDS.filter((f) => f.group === group && (appearance.bordersVisible || !f.key.startsWith("border")));

  return (
    <div
      className="fixed inset-0 z-40 flex items-end justify-center bg-overlay md:items-center"
      onPointerDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Chart settings"
        className="flex max-h-[85dvh] w-full flex-col overflow-hidden rounded-t-xl border border-line bg-raised shadow-2xl md:w-[26rem] md:rounded-xl"
      >
        <div className="flex h-11 shrink-0 items-center justify-between border-b border-line pl-4 pr-2">
          <h2 className="text-sm font-semibold text-fg">Chart settings</h2>
          <ToolButton label="Close" onClick={onClose}>
            <MdClose size={18} />
          </ToolButton>
        </div>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-3 text-sm">
          <Section title="Theme">
            <Row label="Interface and chart theme">
              <select
                value={theme}
                aria-label="Theme"
                onChange={(e) => dispatch(setTheme(e.target.value as Theme))}
                className="h-8 rounded border border-line bg-transparent px-2 capitalize text-fg [&>option]:bg-raised"
              >
                {THEMES.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </Row>
          </Section>

          <Section title="Candles">
            <Toggle label="Candle borders" checked={appearance.bordersVisible} onChange={(v) => dispatch(updateAppearance({ bordersVisible: v }))} />
            {fields("candles").map((f) => (
              <ColorRow key={f.key} label={f.label} value={colorOf(f.key)} onChange={(value) => dispatch(setColor({ theme, key: f.key, value }))} />
            ))}
          </Section>

          <Section title="Canvas">
            <Toggle label="Grid lines" checked={appearance.gridVisible} onChange={(v) => dispatch(updateAppearance({ gridVisible: v }))} />
            {fields("canvas").map((f) => (
              <ColorRow key={f.key} label={f.label} value={colorOf(f.key)} onChange={(value) => dispatch(setColor({ theme, key: f.key, value }))} />
            ))}
            <Row label="Crosshair style">
              <select
                value={appearance.crosshairStyle}
                onChange={(e) => dispatch(updateAppearance({ crosshairStyle: e.target.value as CrosshairStyle }))}
                className="h-8 rounded border border-line bg-transparent px-2 capitalize text-fg [&>option]:bg-raised"
              >
                {CROSSHAIR_STYLES.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </Row>
          </Section>

          <Section title="Scales and spacing">
            <Toggle label="Price scale" checked={appearance.priceScaleVisible} onChange={(v) => dispatch(updateAppearance({ priceScaleVisible: v }))} />
            <Toggle label="Time scale" checked={appearance.timeScaleVisible} onChange={(v) => dispatch(updateAppearance({ timeScaleVisible: v }))} />
            <Toggle label="Bid and ask lines" checked={appearance.bidAskVisible} onChange={(v) => dispatch(updateAppearance({ bidAskVisible: v }))} />
            <Row label={`Candle spacing (${appearance.barSpacing}px)`}>
              <input
                type="range"
                min={BAR_SPACING_RANGE.min}
                max={BAR_SPACING_RANGE.max}
                value={appearance.barSpacing}
                aria-label="Candle spacing"
                onChange={(e) => dispatch(updateAppearance({ barSpacing: Number(e.target.value) }))}
                className="w-36 accent-[var(--color-accent)]"
              />
            </Row>
          </Section>
        </div>

        <div className="flex shrink-0 items-center justify-between border-t border-line px-4 py-2">
          <span className="text-xs text-muted">
            Saved with this workspace. Colours apply to the {theme} theme.
            <ChartLibraryCredit className="mt-0.5 block" />
          </span>
          <button type="button" onClick={() => dispatch(resetAppearance())} className="h-8 rounded px-2 text-xs text-accent hover:bg-hover">
            Reset
          </button>
        </div>
      </div>
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h3 className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-muted">{title}</h3>
      <div className="divide-y divide-line">{children}</div>
    </section>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-h-10 items-center justify-between gap-3 py-1">
      <span className="text-fg">{label}</span>
      {children}
    </div>
  );
}

function Toggle({ label, checked, onChange }: { label: string; checked: boolean; onChange: (value: boolean) => void }) {
  return (
    <Row label={label}>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        onClick={() => onChange(!checked)}
        className={clsx("relative h-6 w-10 shrink-0 rounded-full transition-colors", checked ? "bg-accent" : "bg-hover")}
      >
        <span className={clsx("absolute top-0.5 h-5 w-5 rounded-full bg-knob shadow transition-all", checked ? "left-[1.1rem]" : "left-0.5")} />
      </button>
    </Row>
  );
}

function ColorRow({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  return (
    <Row label={label}>
      <input
        type="color"
        value={value}
        aria-label={label}
        onChange={(e) => onChange(e.target.value)}
        className="h-8 w-10 cursor-pointer rounded border border-line bg-transparent p-0.5"
      />
    </Row>
  );
}
