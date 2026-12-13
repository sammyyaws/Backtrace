"use client";

import { AiOutlineLineChart } from "react-icons/ai";
import {
  MdBarChart,
  MdCandlestickChart,
  MdDarkMode,
  MdFullscreen,
  MdLightMode,
  MdOutlineDashboard,
  MdOutlineSave,
  MdRedo,
  MdUndo,
  MdWaterfallChart,
} from "react-icons/md";
import { TbMathFunction } from "react-icons/tb";
import type { ReactNode } from "react";
import { TIMEFRAME_GROUPS, isTimeframe } from "@/lib/market/timeframes";
import { isTimeframeSupported } from "@/lib/market/service";
import type { ChartType } from "@/lib/market/types";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { setChartType, setTimeframe } from "@/store/slices/chartSlice";
import { toggleTheme } from "@/store/slices/uiSlice";
import SymbolSearch from "./SymbolSearch";
import ToolButton from "./ToolButton";

const CHART_TYPES: { type: ChartType; label: string; icon: ReactNode }[] = [
  { type: "candlestick", label: "Candlesticks", icon: <MdCandlestickChart size={18} /> },
  { type: "bar", label: "OHLC bars", icon: <MdBarChart size={18} /> },
  { type: "line", label: "Line", icon: <AiOutlineLineChart size={18} /> },
  { type: "heikinAshi", label: "Heikin Ashi", icon: <MdWaterfallChart size={18} /> },
];

const Divider = () => <div className="mx-1 h-5 w-px bg-slate-300 dark:bg-slate-700" />;

/** Top navigation toolbar (SRS §3.1.1). */
export default function TopToolbar() {
  const dispatch = useAppDispatch();
  const { instrumentId, timeframe, chartType } = useAppSelector((s) => s.chart);
  const theme = useAppSelector((s) => s.ui.theme);

  const toggleFullscreen = () => {
    if (document.fullscreenElement) document.exitFullscreen();
    else document.documentElement.requestFullscreen();
  };

  return (
    <header className="flex h-11 shrink-0 items-center gap-0.5 border-b border-slate-200 bg-white px-2 dark:border-slate-800 dark:bg-[#131722]">
      <span className="mr-2 text-sm font-bold tracking-wide text-sky-600 dark:text-sky-400">BACKTRACE</span>
      <SymbolSearch />
      <Divider />

      <select
        aria-label="Timeframe"
        value={timeframe}
        onChange={(e) => isTimeframe(e.target.value) && dispatch(setTimeframe(e.target.value))}
        className="h-8 rounded bg-transparent px-1 text-sm font-medium text-slate-700 hover:bg-slate-200 dark:text-slate-200 dark:hover:bg-slate-800 [&>optgroup]:bg-white dark:[&>optgroup]:bg-slate-900"
      >
        {TIMEFRAME_GROUPS.map((g) => (
          <optgroup key={g.label} label={g.label}>
            {g.items.map((tf) => (
              <option key={tf} value={tf} disabled={!isTimeframeSupported(instrumentId, tf)}>
                {tf}
              </option>
            ))}
          </optgroup>
        ))}
      </select>
      <Divider />

      {CHART_TYPES.map(({ type, label, icon }) => (
        <ToolButton key={type} label={label} active={chartType === type} onClick={() => dispatch(setChartType(type))}>
          {icon}
        </ToolButton>
      ))}
      <Divider />

      {/* Phase 2 / persistence features — present in the layout, wired up later. */}
      <ToolButton label="Indicators (coming in Phase 2)" disabled>
        <TbMathFunction size={18} /> <span className="text-xs">Indicators</span>
      </ToolButton>
      <ToolButton label="Undo (coming soon)" disabled>
        <MdUndo size={18} />
      </ToolButton>
      <ToolButton label="Redo (coming soon)" disabled>
        <MdRedo size={18} />
      </ToolButton>

      <div className="ml-auto flex items-center gap-0.5">
        <ToolButton label="Layouts (coming soon)" disabled>
          <MdOutlineDashboard size={18} />
        </ToolButton>
        <ToolButton label="Save workspace (coming soon)" disabled>
          <MdOutlineSave size={18} />
        </ToolButton>
        <ToolButton label={theme === "dark" ? "Light theme" : "Dark theme"} onClick={() => dispatch(toggleTheme())}>
          {theme === "dark" ? <MdLightMode size={18} /> : <MdDarkMode size={18} />}
        </ToolButton>
        <ToolButton label="Fullscreen" onClick={toggleFullscreen}>
          <MdFullscreen size={20} />
        </ToolButton>
      </div>
    </header>
  );
}
