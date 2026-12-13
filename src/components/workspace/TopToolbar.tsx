"use client";

import clsx from "clsx";
import { useEffect, useRef, useState } from "react";
import { MdArrowDropDown, MdCheck, MdDarkMode, MdInstallMobile, MdFullscreen, MdLightMode, MdOutlineDashboard, MdRedo, MdUndo } from "react-icons/md";
import { TbMathFunction } from "react-icons/tb";
import { CHART_TYPES } from "@/lib/chart-types";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { setChartType } from "@/store/slices/chartSlice";
import { toggleTheme } from "@/store/slices/uiSlice";
import { useInstallPrompt } from "@/components/pwa/useInstallPrompt";
import ChartSettings from "./ChartSettings";
import Divider from "./Divider";
import SymbolSearch from "./SymbolSearch";
import TimeframeSelect from "./TimeframeSelect";
import ToolButton from "./ToolButton";
import WorkspaceMenu from "./WorkspaceMenu";

/**
 * Top navigation toolbar (SRS §3.1.1). Built from small sections:
 * chart types come from the registry in lib/chart-types.
 */
export default function TopToolbar() {
  return (
    <header className="flex h-11 shrink-0 items-center gap-0.5 max-md:overflow-x-auto border-b border-line bg-panel px-2 max-md:h-12 max-md:px-1">
      <span className="mr-2 text-sm font-bold tracking-wide text-accent max-md:hidden">BACKTRACE</span>
      <SymbolSearch />
      <Divider />
      <TimeframeSelect />
      <Divider />
      <ChartTypePicker />
      <Divider className="max-md:hidden" />
      <EditActions />
      <div className="ml-auto flex items-center gap-0.5">
        <WorkspaceActions />
      </div>
    </header>
  );
}

/**
 * Chart type selector. Desktop shows every type as an icon in the toolbar.
 * Phones get one button (the current type + a chevron) that opens a menu,
 * so the types don't take up the narrow top bar.
 */
function ChartTypePicker() {
  const dispatch = useAppDispatch();
  const chartType = useAppSelector((s) => s.chart.chartType);
  const types = CHART_TYPES.filter((t) => t.enabled !== false);

  return (
    <>
      <div className="flex items-center gap-0.5 max-md:hidden">
        {types.map(({ id, label, icon: Icon }) => (
          <ToolButton key={id} label={label} active={chartType === id} onClick={() => dispatch(setChartType(id))}>
            <Icon size={18} />
          </ToolButton>
        ))}
      </div>
      <ChartTypeMenu />
    </>
  );
}

/** Phone-only dropdown version of the chart type selector. */
function ChartTypeMenu() {
  const dispatch = useAppDispatch();
  const chartType = useAppSelector((s) => s.chart.chartType);
  const types = CHART_TYPES.filter((t) => t.enabled !== false);
  const current = types.find((t) => t.id === chartType) ?? types[0];
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const open = pos !== null;

  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => {
      if (!boxRef.current?.contains(e.target as Node)) setPos(null);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setPos(null);
    const onResize = () => setPos(null);
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", onKey);
    window.addEventListener("resize", onResize);
    return () => {
      document.removeEventListener("pointerdown", close);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", onResize);
    };
  }, [open]);

  if (!current) return null;
  const CurrentIcon = current.icon;

  const toggle = (e: React.MouseEvent<HTMLButtonElement>) => {
    if (open) return setPos(null);
    // The header scrolls sideways on phones, which would clip an absolutely
    // positioned menu, so the menu is fixed and placed under the button.
    const r = e.currentTarget.getBoundingClientRect();
    setPos({ left: Math.min(r.left, window.innerWidth - 200), top: r.bottom + 4 });
  };

  return (
    <div ref={boxRef} className="md:hidden">
      <ToolButton label={`Chart type: ${current.label}`} active={open} onClick={toggle} aria-haspopup="menu" aria-expanded={open}>
        <CurrentIcon size={18} />
        <MdArrowDropDown size={16} className="-ml-1" />
      </ToolButton>
      {pos && (
        <ul
          role="menu"
          aria-label="Chart type"
          style={{ left: pos.left, top: pos.top }}
          className="fixed z-40 w-48 rounded-md border border-line bg-raised py-1 shadow-xl"
        >
          {types.map(({ id, label, icon: Icon }) => (
            <li key={id}>
              <button
                type="button"
                role="menuitemradio"
                aria-checked={chartType === id}
                onClick={() => {
                  dispatch(setChartType(id));
                  setPos(null);
                }}
                className={clsx(
                  "flex w-full items-center gap-3 px-3 py-2.5 text-left text-sm hover:bg-hover",
                  chartType === id ? "text-accent" : "text-fg",
                )}
              >
                <Icon size={18} />
                <span className="flex-1">{label}</span>
                {chartType === id && <MdCheck size={16} />}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Indicators and undo/redo: present in the layout, wired up in Phase 2. */
function EditActions() {
  return (
    <div className="flex items-center gap-0.5 max-md:hidden">
      <ToolButton label="Indicators (coming in Phase 2)" disabled>
        <TbMathFunction size={18} /> <span className="text-xs">Indicators</span>
      </ToolButton>
      <ToolButton label="Undo (coming soon)" disabled>
        <MdUndo size={18} />
      </ToolButton>
      <ToolButton label="Redo (coming soon)" disabled>
        <MdRedo size={18} />
      </ToolButton>
    </div>
  );
}

function WorkspaceActions() {
  const dispatch = useAppDispatch();
  const theme = useAppSelector((s) => s.ui.theme);
  const install = useInstallPrompt(); // null unless the browser can install the app

  const toggleFullscreen = () => {
    if (document.fullscreenElement) document.exitFullscreen();
    else document.documentElement.requestFullscreen();
  };

  return (
    <>
      {install && (
        <ToolButton label="Install Backtrace" onClick={install}>
          <MdInstallMobile size={18} />
        </ToolButton>
      )}
      <ToolButton label="Layouts (coming soon)" disabled className="max-md:hidden">
        <MdOutlineDashboard size={18} />
      </ToolButton>
      <WorkspaceMenu />
      <ChartSettings />
      <ToolButton label="Switch theme" onClick={() => dispatch(toggleTheme())} className="max-md:hidden">
        {theme === "dark" ? <MdLightMode size={18} /> : <MdDarkMode size={18} />}
      </ToolButton>
      <ToolButton label="Fullscreen" onClick={toggleFullscreen} className="max-md:hidden">
        <MdFullscreen size={20} />
      </ToolButton>
    </>
  );
}
