"use client";

import { MdExpandLess, MdExpandMore } from "react-icons/md";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { toggleBottomPanel } from "@/store/slices/uiSlice";
import ToolButton from "./ToolButton";

const TABS = ["Replay", "Backtesting", "Trading journal", "Data"];

/** Bottom panel (SRS §3.1.5): reserved for future replay, backtesting and journal features. */
export default function BottomPanel() {
  const dispatch = useAppDispatch();
  const open = useAppSelector((s) => s.ui.bottomPanelOpen);

  return (
    <section className="shrink-0 border-t border-slate-200 bg-white dark:border-slate-800 dark:bg-[#131722]">
      <div className="flex h-9 items-center gap-1 px-2">
        {TABS.map((t) => (
          <span key={t} className="rounded px-2 py-1 text-xs text-slate-500" title="Coming in a later phase">
            {t}
          </span>
        ))}
        <ToolButton
          className="ml-auto"
          label={open ? "Collapse panel" : "Expand panel"}
          onClick={() => dispatch(toggleBottomPanel())}
        >
          {open ? <MdExpandMore size={18} /> : <MdExpandLess size={18} />}
        </ToolButton>
      </div>
      {open && (
        <div className="flex h-40 items-center justify-center text-sm text-slate-500">
          Market replay and backtesting arrive in Phases 3 and 4.
        </div>
      )}
    </section>
  );
}
