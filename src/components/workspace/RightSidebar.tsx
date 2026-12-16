"use client";

import clsx from "clsx";
import { useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { MdChevronLeft, MdChevronRight } from "react-icons/md";
import { useDeviceNumber } from "@/lib/ui/devicePrefs";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { toggleRightSidebar } from "@/store/slices/uiSlice";
import ToolButton from "./ToolButton";
import SidebarContent from "./SidebarContent";

export const SIDEBAR_DEFAULT_WIDTH = 288;
const MIN_WIDTH = 240;
const MAX_WIDTH = 640;
/** The chart always keeps at least this much of the window. */
const MIN_CHART = 360;
const KEY_STEP = 16;

function clampWidth(width: number): number {
  const room = typeof window === "undefined" ? MAX_WIDTH : window.innerWidth - MIN_CHART;
  return Math.round(Math.max(MIN_WIDTH, Math.min(MAX_WIDTH, room, width)));
}

/**
 * Collapsible right sidebar (SRS §3.1.4). Its content (watchlist, instrument info, indicators,
 * drawings) is composed in SidebarContent. Drag its left edge to resize it (double-click resets);
 * the width is remembered on this device.
 */
export default function RightSidebar() {
  const dispatch = useAppDispatch();
  const open = useAppSelector((s) => s.ui.rightSidebarOpen);
  const [savedWidth, saveWidth] = useDeviceNumber("rightSidebarWidth", SIDEBAR_DEFAULT_WIDTH);
  const [dragWidth, setDragWidth] = useState<number | null>(null);
  const drag = useRef<{ startX: number; startWidth: number } | null>(null);
  const width = clampWidth(dragWidth ?? savedWidth);

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { startX: e.clientX, startWidth: width };
    setDragWidth(width);
  };
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (!drag.current) return;
    // The handle is on the left edge: moving left makes the sidebar wider.
    setDragWidth(clampWidth(drag.current.startWidth + drag.current.startX - e.clientX));
  };
  const endDrag = () => {
    if (!drag.current) return;
    drag.current = null;
    if (dragWidth !== null) saveWidth(dragWidth);
    setDragWidth(null);
  };
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = e.shiftKey ? KEY_STEP * 4 : KEY_STEP;
    if (e.key === "ArrowLeft") saveWidth(clampWidth(width + step));
    else if (e.key === "ArrowRight") saveWidth(clampWidth(width - step));
    else if (e.key === "Home") saveWidth(MIN_WIDTH);
    else if (e.key === "End") saveWidth(clampWidth(MAX_WIDTH));
    else return;
    e.preventDefault();
  };

  return (
    // Desktop/tablet only; phones get the floating dock instead (MobileDock).
    <aside
      className={clsx("relative flex shrink-0 flex-col border-l border-line bg-panel max-md:hidden", !open && "w-11")}
      style={open ? { width } : undefined}
    >
      {open && (
        <div
          role="separator"
          aria-orientation="vertical"
          aria-label="Resize panels"
          aria-valuemin={MIN_WIDTH}
          aria-valuemax={MAX_WIDTH}
          aria-valuenow={width}
          tabIndex={0}
          title="Drag to resize · double-click to reset"
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
          onDoubleClick={() => saveWidth(SIDEBAR_DEFAULT_WIDTH)}
          onKeyDown={onKeyDown}
          className={clsx(
            "group absolute inset-y-0 -left-1.5 z-20 w-3 cursor-col-resize touch-none outline-none",
            "after:absolute after:inset-y-0 after:left-1/2 after:w-0.5 after:-translate-x-1/2 after:transition-colors",
            dragWidth !== null ? "after:bg-accent" : "hover:after:bg-accent focus-visible:after:bg-accent",
          )}
        />
      )}
      {/* While dragging, keep the chart from taking the pointer and selecting text. */}
      {dragWidth !== null && <div className="fixed inset-0 z-10 cursor-col-resize select-none" />}
      <div className="flex h-10 items-center justify-between border-b border-line px-1.5">
        {open && <span className="pl-1 text-xs font-semibold uppercase tracking-wide text-muted">Panels</span>}
        <ToolButton label={open ? "Collapse sidebar" : "Expand sidebar"} onClick={() => dispatch(toggleRightSidebar())}>
          {open ? <MdChevronRight size={18} /> : <MdChevronLeft size={18} />}
        </ToolButton>
      </div>
      {open && <SidebarContent />}
    </aside>
  );
}
