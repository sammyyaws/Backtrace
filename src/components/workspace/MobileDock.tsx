"use client";

import clsx from "clsx";
import { MdClose, MdFormatListBulleted, MdViewSidebar, MdViewAgenda } from "react-icons/md";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { setMobileWatchlistOpen, toggleBottomPanel, toggleMobileDock } from "@/store/slices/uiSlice";
import LeftToolbar from "./LeftToolbar";
import ToolButton from "./ToolButton";
import Watchlist from "./Watchlist";

/**
 * Phone layout (below the `md` breakpoint). The sidebars are hidden so the chart
 * gets the whole screen; a floating button reveals them as icon rails that overlay
 * the chart (no resize). Icons that hold content (the watchlist) open a panel.
 * Rendered inside the chart area, so it is positioned relative to the chart.
 * To add a right-rail section, add another icon button + panel below.
 */
export default function MobileDock() {
  const dispatch = useAppDispatch();
  const dockOpen = useAppSelector((s) => s.ui.mobileDockOpen);
  const watchlistOpen = useAppSelector((s) => s.ui.mobileWatchlistOpen);
  const bottomPanelOpen = useAppSelector((s) => s.ui.bottomPanelOpen);

  return (
    <div className="md:hidden">
      {dockOpen && (
        <>
          {/* Left rail: drawing tools. Scrolls when taller than the chart; stops above the toggle. */}
          <LeftToolbar className="absolute bottom-16 left-0 top-0 z-20 overflow-y-auto shadow-lg" />

          {/* Right rail: one icon per panel. */}
          <aside className="absolute right-0 top-0 z-20 flex flex-col items-center gap-1 border-l border-b border-line bg-panel p-1 shadow-lg">
            <ToolButton
              label="Watchlist"
              active={watchlistOpen}
              onClick={() => dispatch(setMobileWatchlistOpen(!watchlistOpen))}
            >
              <MdFormatListBulleted size={18} />
            </ToolButton>
            <ToolButton label="Replay, backtesting and data" active={bottomPanelOpen} onClick={() => dispatch(toggleBottomPanel())}>
              <MdViewAgenda size={18} />
            </ToolButton>
          </aside>

          {watchlistOpen && (
            <section className="absolute bottom-0 right-11 top-0 z-20 flex w-64 max-w-[calc(100%-5.5rem)] flex-col border-l border-line bg-panel shadow-lg">
              <div className="flex h-10 shrink-0 items-center justify-between border-b border-line pl-3 pr-1.5">
                <span className="text-xs font-semibold uppercase tracking-wide text-muted">Watchlist</span>
                <ToolButton label="Close watchlist" onClick={() => dispatch(setMobileWatchlistOpen(false))}>
                  <MdClose size={18} />
                </ToolButton>
              </div>
              {/* Picking a symbol closes the panel so the chart is visible again. */}
              <div className="flex min-h-0 flex-1 flex-col" onClick={() => dispatch(setMobileWatchlistOpen(false))}>
                <Watchlist />
              </div>
            </section>
          )}
        </>
      )}

      {/* Floating square toggle. Bottom-left keeps clear of the price scale (right) and the symbol legend (top). */}
      <button
        type="button"
        title={dockOpen ? "Hide tools" : "Show tools"}
        aria-label={dockOpen ? "Hide tools" : "Show tools"}
        aria-pressed={dockOpen}
        onClick={() => dispatch(toggleMobileDock())}
        className={clsx(
          "absolute bottom-9 left-2 z-30 flex h-11 w-11 items-center justify-center rounded-lg border border-line bg-panel shadow-lg",
          "active:bg-hover",
          dockOpen ? "text-accent" : "text-fg",
        )}
      >
        {dockOpen ? <MdClose size={22} /> : <MdViewSidebar size={22} />}
      </button>
    </div>
  );
}
