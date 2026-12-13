"use client";

import { MdDarkMode, MdInstallMobile, MdFullscreen, MdLightMode, MdOutlineDashboard, MdRedo, MdUndo } from "react-icons/md";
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

function ChartTypePicker() {
  const dispatch = useAppDispatch();
  const chartType = useAppSelector((s) => s.chart.chartType);

  return CHART_TYPES.filter((t) => t.enabled !== false).map(({ id, label, icon: Icon }) => (
    <ToolButton key={id} label={label} active={chartType === id} onClick={() => dispatch(setChartType(id))}>
      <Icon size={18} />
    </ToolButton>
  ));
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
