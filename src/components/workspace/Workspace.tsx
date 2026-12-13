"use client";

import clsx from "clsx";
import { useAppSelector } from "@/store/hooks";
import ChartCanvas from "@/components/chart/ChartCanvas";
import TopToolbar from "./TopToolbar";
import LeftToolbar from "./LeftToolbar";
import RightSidebar from "./RightSidebar";
import BottomPanel from "./BottomPanel";

/** Main chart workspace (SRS §3.1, §9.3): the chart gets the largest share of the screen. */
export default function Workspace() {
  const theme = useAppSelector((s) => s.ui.theme);

  return (
    <div className={clsx(theme, "flex h-dvh flex-col overflow-hidden bg-slate-100 dark:bg-[#0b0e14]")}>
      <TopToolbar />
      <div className="flex min-h-0 flex-1">
        <LeftToolbar />
        <main className="flex min-w-0 flex-1 flex-col">
          <div className="min-h-0 flex-1">
            <ChartCanvas />
          </div>
          <BottomPanel />
        </main>
        <RightSidebar />
      </div>
    </div>
  );
}
