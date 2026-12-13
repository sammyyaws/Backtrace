"use client";

import ChartCanvas from "@/components/chart/ChartCanvas";
import { useAppSelector } from "@/store/hooks";
import BottomPanel from "./BottomPanel";
import LeftToolbar from "./LeftToolbar";
import MobileDock from "./MobileDock";
import RightSidebar from "./RightSidebar";
import TopToolbar from "./TopToolbar";

/** Main chart workspace (SRS §3.1, §9.3): the chart gets the largest share of the screen. */
export default function Workspace() {
  const theme = useAppSelector((s) => s.ui.theme);

  return (
    // The theme name is a class that switches the CSS tokens in globals.css.
    <div className={`${theme} flex h-dvh flex-col overflow-hidden bg-canvas pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)] text-fg`}>
      <TopToolbar />
      <div className="flex min-h-0 flex-1">
        <LeftToolbar className="max-md:hidden" />
        <main className="flex min-w-0 flex-1 flex-col">
          <div className="relative min-h-0 flex-1">
            <ChartCanvas />
            <MobileDock />
          </div>
          <BottomPanel />
        </main>
        <RightSidebar />
      </div>
    </div>
  );
}
