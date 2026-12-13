"use client";

import clsx from "clsx";
import { MdChevronLeft, MdChevronRight } from "react-icons/md";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { toggleRightSidebar } from "@/store/slices/uiSlice";
import ToolButton from "./ToolButton";
import SidebarContent from "./SidebarContent";

/**
 * Collapsible right sidebar (SRS §3.1.4). Its content (watchlist, instrument
 * info; later the drawings panel) is composed in SidebarContent.
 */
export default function RightSidebar() {
  const dispatch = useAppDispatch();
  const open = useAppSelector((s) => s.ui.rightSidebarOpen);

  return (
    // Desktop/tablet only; phones get the floating dock instead (MobileDock).
    <aside className={clsx("flex shrink-0 flex-col border-l border-line bg-panel max-md:hidden", open ? "w-72" : "w-11")}>
      <div className="flex h-10 items-center justify-between border-b border-line px-1.5">
        {open && <span className="pl-1 text-xs font-semibold uppercase tracking-wide text-muted">Watchlist</span>}
        <ToolButton label={open ? "Collapse sidebar" : "Expand sidebar"} onClick={() => dispatch(toggleRightSidebar())}>
          {open ? <MdChevronRight size={18} /> : <MdChevronLeft size={18} />}
        </ToolButton>
      </div>
      {open && <SidebarContent />}
    </aside>
  );
}
