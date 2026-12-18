"use client";

import ChartCanvas from "@/components/chart/ChartCanvas";
import { useEffect } from "react";
import DrawingBar from "@/components/drawing/DrawingBar";
import DrawingDialog from "@/components/drawing/DrawingDialog";
import IndicatorLibrary from "@/components/indicators/IndicatorLibrary";
import IndicatorSettingsDialog from "@/components/indicators/IndicatorSettingsDialog";
import DrawingHint from "@/components/drawing/DrawingHint";
import DrawingLimitNotice from "@/components/drawing/DrawingLimitNotice";
import FavoritesBar from "@/components/drawing/FavoritesBar";
import ToolFlyout from "@/components/drawing/ToolFlyout";
import { loadCatalog } from "@/lib/market/catalog";
import { useAppSelector } from "@/store/hooks";
import { useCloudSync, useWorkspaceService } from "@/store/persistence/usePersistence";
import SessionSync from "@/components/backtesting/SessionSync";
import BacktestDeepLink from "@/components/backtesting/BacktestDeepLink";
import BottomPanel from "./BottomPanel";
import LeftToolbar from "./LeftToolbar";
import MobileDock from "./MobileDock";
import RightSidebar from "./RightSidebar";
import TopToolbar from "./TopToolbar";
import WorkspaceSkeleton from "./WorkspaceSkeleton";

/** Main chart workspace (SRS §3.1, §9.3): the chart gets the largest share of the screen. */
export default function Workspace() {
  const theme = useAppSelector((s) => s.ui.theme);
  const status = useAppSelector((s) => s.workspace.status);
  const service = useWorkspaceService();
  const cloud = useCloudSync();

  // Restore the saved workspace and start autosaving (local-first, SRS §3.7.1),
  // then, if someone is logged in, sync with their account.
  useEffect(() => {
    void service.init().then(() => cloud.start());
  }, [service, cloud]);

  // Every provider's symbols (Deriv, Binance, ...) for the search bars and watchlists.
  useEffect(() => {
    void loadCatalog();
  }, []);

  // Wait for the saved state so the chart doesn't load defaults and then reload.
  if (status === "loading") return <WorkspaceSkeleton />;

  return (
    // The theme name is a class that switches the CSS tokens in globals.css.
    <div className={`${theme} flex h-dvh flex-col overflow-hidden bg-canvas pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)] text-fg`}>
      <TopToolbar />
      <div className="flex min-h-0 flex-1">
        <LeftToolbar className="max-md:hidden" />
        <main className="flex min-w-0 flex-1 flex-col">
          <div className="relative min-h-0 flex-1">
            <ChartCanvas />
            <DrawingBar />
            <DrawingHint />
            <FavoritesBar />
            <DrawingLimitNotice />
            <ToolFlyout />
            <MobileDock />
          </div>
          <BottomPanel />
          <SessionSync />
          <BacktestDeepLink />
        </main>
        <RightSidebar />
      </div>
      <DrawingDialog />
      <IndicatorLibrary />
      <IndicatorSettingsDialog />
    </div>
  );
}
